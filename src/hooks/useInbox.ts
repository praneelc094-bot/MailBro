import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { actionQueue, setConnectedAccounts } from '../actions';
import { restoreGoogle, signInGoogle, signOutGoogle } from '../auth/google';
import {
  isMicrosoftConfigured,
  restoreMicrosoft,
  signInMicrosoft,
  signOutMicrosoft,
} from '../auth/microsoft';
import { HttpError } from '../lib/http';
import { accountKey, isSameAccount, type Account } from '../mail/accounts';
import { clearAccountMails, loadCachedMails, saveAccountMails } from '../mail/cache';
import { createGmailProvider } from '../mail/gmail';
import { groupMails } from '../mail/grouping';
import { createOutlookProvider } from '../mail/outlook';
import { deleteSenderRule, loadSenderRules, saveSenderRule, type SenderRule } from '../mail/senderRules';
import type { ActionKind, MailCategory, MailProvider, MailSummary, ProviderId } from '../mail/types';

export type AccountError = {
  message: string;
  /** Signing in to the account again would fix it. */
  signIn: boolean;
};
/** By accountKey(), or by provider for an account that couldn't be added. */
type Errors = Record<string, AccountError>;

/** The most recent action, offered for undo. */
export type LastAction = { ids: number[]; kind: ActionKind; count: number; mails: MailSummary[] };

/** How often to retry queued changes while some are waiting. */
const RETRY_INTERVAL_MS = 30_000;

const signIn: Record<ProviderId, (email?: string) => Promise<string | null>> = {
  gmail: signInGoogle,
  outlook: () => signInMicrosoft(),
};
const signOut: Record<ProviderId, (email: string) => Promise<void>> = {
  gmail: signOutGoogle,
  outlook: () => signOutMicrosoft(),
};

function describeError(provider: ProviderId, error: unknown): string {
  const code = (error as { code?: unknown })?.code;
  const message = error instanceof Error ? error.message : String(error);
  if (provider === 'gmail' && (code === 'DEVELOPER_ERROR' || code === '10' || /DEVELOPER_ERROR|UNREGISTERED_ON_API_CONSOLE/.test(message))) {
    return "Google doesn't recognise this build. In Google Cloud, check the Android OAuth client's package name (com.praneelstg.heymail) and SHA-1.";
  }
  if (
    provider === 'gmail' &&
    error instanceof HttpError &&
    error.status === 403 &&
    /has not been used in project|is disabled|SERVICE_DISABLED/.test(error.body)
  ) {
    return 'The Gmail API is turned off in your Google Cloud project. Enable it there, wait a minute, then pull down to refresh.';
  }
  if (!(error instanceof HttpError) && /network request failed/i.test(message)) {
    return "Can't reach the server. Check your connection, then pull down to refresh.";
  }
  if (code === 'GOOGLE_REFUSED') {
    return `Google didn't allow access to this account (${message}). Check that it's still on this phone, then sign in again.`;
  }
  return message;
}

function toError(provider: ProviderId, error: unknown): AccountError {
  const code = (error as { code?: unknown })?.code;
  return {
    message: describeError(provider, error),
    signIn: code === 'NEEDS_SIGN_IN' || code === 'GOOGLE_REFUSED',
  };
}

function providerFor({ provider, account }: Account): MailProvider {
  return provider === 'gmail' ? createGmailProvider(account) : createOutlookProvider(account);
}

/** With `added`, once. Google's accounts come first. */
function withAccount(accounts: Account[], added: Account): Account[] {
  const all = [...accounts.filter((a) => !isSameAccount(a, added)), added];
  // Signing in again leaves an account where it was.
  const at = accounts.findIndex((a) => isSameAccount(a, added));
  if (at >= 0) return accounts.map((a, i) => (i === at ? added : a));
  return [...all.filter((a) => a.provider === 'gmail'), ...all.filter((a) => a.provider !== 'gmail')];
}

/**
 * Connected accounts, the merged unread list (with queued changes applied), and
 * the mail actions with their sync state and undo.
 */
export function useInbox() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [serverMails, setServerMails] = useState<MailSummary[]>([]);
  const [fetchStartedAt, setFetchStartedAt] = useState(0);
  const [errors, setErrors] = useState<Errors>({});
  const [restoring, setRestoring] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  /** The accountKey() being changed, or the provider an account is being added for. */
  const [busy, setBusy] = useState<string | null>(null);
  const [lastAction, setLastAction] = useState<LastAction | null>(null);
  const [rules, setRules] = useState<SenderRule[]>([]);
  /** Everything done since the app started and not undone, oldest first. */
  const history = useRef<LastAction[]>([]);
  const accountsRef = useRef(accounts);
  const lastFetch = useRef<{ mails: MailSummary[]; startedAt: number }>({ mails: [], startedAt: 0 });

  const queueVersion = useSyncExternalStore(
    (listener) => actionQueue.subscribe(listener),
    actionQueue.getVersion,
  );

  const load = useCallback(async (current: Account[]) => {
    accountsRef.current = current;
    setConnectedAccounts(current);
    setRefreshing(true);

    // Send queued changes first so the fresh list reflects them. Failures stay queued.
    await actionQueue.sync().catch(() => undefined);

    const startedAt = Date.now();
    const providers = current.map(providerFor);
    const results = await Promise.allSettled(providers.map((p) => p.list()));

    // Ignore results if the accounts changed while this load was running.
    if (accountsRef.current !== current) return;

    const nextErrors: Errors = {};
    const merged: MailSummary[] = [];
    const previous = lastFetch.current;
    results.forEach((result, i) => {
      const { id, account } = providers[i];
      if (result.status === 'fulfilled') {
        merged.push(...result.value);
        // Keep a copy on the phone for the next start and for offline use.
        saveAccountMails(id, account, result.value, startedAt).catch(() => undefined);
      } else {
        nextErrors[accountKey({ provider: id, account })] = toError(id, result.reason);
        // Offline or failing: keep showing what this account had, rather than nothing.
        merged.push(...previous.mails.filter((m) => m.provider === id && m.account === account));
      }
    });
    // Kept mails are as old as the previous fetch, so local changes are applied
    // on top of them as if it were still that time.
    const allFresh = Object.keys(nextErrors).length === 0;
    lastFetch.current = { mails: merged, startedAt: allFresh ? startedAt : previous.startedAt };
    setServerMails(merged);
    setFetchStartedAt(lastFetch.current.startedAt);
    setErrors(nextErrors);
    setRefreshing(false);
  }, []);

  // On start: restore sign-ins, the queue and sender rules, show the saved list at
  // once, then fetch a fresh one.
  useEffect(() => {
    (async () => {
      const [gmail, outlook, savedRules] = await Promise.allSettled([
        restoreGoogle(),
        restoreMicrosoft(),
        loadSenderRules(),
        actionQueue.load(),
      ]);
      const restored: Account[] = [
        ...(gmail.status === 'fulfilled' ? gmail.value : []).map((account) => ({ provider: 'gmail' as const, account })),
        ...(outlook.status === 'fulfilled' && outlook.value
          ? [{ provider: 'outlook' as const, account: outlook.value }]
          : []),
      ];
      if (savedRules.status === 'fulfilled') setRules(savedRules.value);

      const cached = await loadCachedMails(restored).catch(() => null);
      if (cached && cached.mails.length > 0) {
        // Leave out mails handled after this list was saved.
        await actionQueue.loadDoneSince(cached.fetchedAt).catch(() => undefined);
        lastFetch.current = { mails: cached.mails, startedAt: cached.fetchedAt };
        setServerMails(cached.mails);
        setFetchStartedAt(cached.fetchedAt);
      }
      setAccounts(restored);
      setRestoring(false);
      await load(restored);
    })();
  }, [load]);

  const pending = useMemo(() => actionQueue.pending, [queueVersion]); // eslint-disable-line react-hooks/exhaustive-deps
  const failures = useMemo(() => actionQueue.failures, [queueVersion]); // eslint-disable-line react-hooks/exhaustive-deps
  const mails = useMemo(
    () => actionQueue.overlay(serverMails, fetchStartedAt),
    [serverMails, fetchStartedAt, queueVersion], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const groups = useMemo(() => groupMails(mails, rules), [mails, rules]);

  /** Always sort mail from this sender (address or domain) into `category`. */
  const addRule = useCallback(async (match: string, category: MailCategory) => {
    const rule = await saveSenderRule(match, category);
    setRules((prev) => [rule, ...prev.filter((r) => r.match !== rule.match)]);
  }, []);

  const removeRule = useCallback(async (match: string) => {
    await deleteSenderRule(match);
    setRules((prev) => prev.filter((r) => r.match !== match.toLowerCase()));
  }, []);

  // Retry queued changes when the app comes back to the foreground, and every
  // 30 s while any are waiting (e.g. after being offline).
  const hasPending = pending.length > 0;
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void actionQueue.sync();
    });
    const timer = hasPending ? setInterval(() => void actionQueue.sync(), RETRY_INTERVAL_MS) : null;
    return () => {
      subscription.remove();
      if (timer) clearInterval(timer);
    };
  }, [hasPending]);

  const refresh = useCallback(() => load(accountsRef.current), [load]);

  /** Add an account, or sign in again to `email`. */
  const connect = useCallback(
    async (provider: ProviderId, email?: string) => {
      const key = email ? accountKey({ provider, account: email }) : provider;
      setBusy(key);
      try {
        const signedIn = await signIn[provider](email);
        if (!signedIn) return; // backed out of the sign-in screen
        const next = withAccount(accountsRef.current, { provider, account: signedIn });
        setAccounts(next);
        await load(next);
      } catch (error) {
        setErrors((prev) => ({ ...prev, [key]: toError(provider, error) }));
      } finally {
        setBusy(null);
      }
    },
    [load],
  );

  const disconnect = useCallback(
    async (account: Account) => {
      setBusy(accountKey(account));
      try {
        await signOut[account.provider](account.account);
        await clearAccountMails(account.provider, account.account).catch(() => undefined);
      } finally {
        const next = accountsRef.current.filter((a) => !isSameAccount(a, account));
        setAccounts(next);
        setBusy(null);
        await load(next);
      }
    },
    [load],
  );

  /**
   * Trash, archive or mark read: applied on screen at once, sent in the background.
   * False if it couldn't be saved, in which case nothing was changed.
   */
  const perform = useCallback(async (kind: ActionKind, targets: MailSummary[]): Promise<boolean> => {
    if (targets.length === 0) return false;
    try {
      const records = await actionQueue.perform(kind, targets);
      const action = { ids: records.map((r) => r.id), kind, count: targets.length, mails: targets };
      history.current.push(action);
      setLastAction(action);
      return true;
    } catch (error) {
      // Only reachable if the on-device database fails; nothing was changed.
      const { provider } = targets[0];
      const message = `Couldn't save that change: ${describeError(provider, error)}`;
      setErrors((prev) => ({ ...prev, [accountKey(targets[0])]: { message, signIn: false } }));
      return false;
    }
  }, []);

  /** Reverse one action. False if there was nothing left to reverse. */
  const reverse = useCallback(async (action: LastAction): Promise<boolean> => {
    history.current = history.current.filter((a) => a !== action);
    setLastAction((shown) => (shown === action ? null : shown));
    let undone = false;
    for (const id of action.ids) undone = (await actionQueue.undo(id)) || undone;
    return undone;
  }, []);

  const undoLast = useCallback(async () => {
    if (lastAction) await reverse(lastAction);
  }, [lastAction, reverse]);

  /**
   * Undo the newest action, even after the on-screen offer has gone.
   * Returns the mails put back, or null if there was nothing to undo.
   */
  const undoNewest = useCallback(async (): Promise<MailSummary[] | null> => {
    // Only ever the newest: skipping one that can't be undone would undo something unexpected.
    const action = history.current.at(-1);
    return action && (await reverse(action)) ? action.mails : null;
  }, [reverse]);

  const dismissUndo = useCallback(() => setLastAction(null), []);

  return {
    accounts,
    mails,
    groups,
    rules,
    addRule,
    removeRule,
    errors,
    restoring,
    refreshing,
    busy,
    outlookConfigured: isMicrosoftConfigured(),
    refresh,
    connect,
    disconnect,
    perform,
    lastAction,
    undoLast,
    undoNewest,
    dismissUndo,
    pending,
    failures,
    dismissFailures: () => actionQueue.dismissFailures(),
  };
}
