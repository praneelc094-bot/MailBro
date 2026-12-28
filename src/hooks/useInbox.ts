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
import { clearAccountMails, loadCachedMails, saveAccountMails } from '../mail/cache';
import { createGmailProvider } from '../mail/gmail';
import { groupMails } from '../mail/grouping';
import { createOutlookProvider } from '../mail/outlook';
import { deleteSenderRule, loadSenderRules, saveSenderRule, type SenderRule } from '../mail/senderRules';
import type { ActionKind, MailCategory, MailProvider, MailSummary, ProviderId } from '../mail/types';

type Accounts = Record<ProviderId, string | null>;
type Errors = Partial<Record<ProviderId, string>>;

/** The most recent action, offered for undo. */
export type LastAction = { ids: number[]; kind: ActionKind; count: number; mails: MailSummary[] };

/** How often to retry queued changes while some are waiting. */
const RETRY_INTERVAL_MS = 30_000;

const signIn: Record<ProviderId, () => Promise<string | null>> = {
  gmail: signInGoogle,
  outlook: signInMicrosoft,
};
const signOut: Record<ProviderId, () => Promise<void>> = {
  gmail: signOutGoogle,
  outlook: signOutMicrosoft,
};

function describeError(provider: ProviderId, error: unknown): string {
  const code = (error as { code?: unknown })?.code;
  const message = error instanceof Error ? error.message : String(error);
  if (provider === 'gmail' && (code === 'DEVELOPER_ERROR' || code === '10' || message.includes('DEVELOPER_ERROR'))) {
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
  return message;
}

function providersFor(accounts: Accounts): MailProvider[] {
  const providers: MailProvider[] = [];
  if (accounts.gmail) providers.push(createGmailProvider(accounts.gmail));
  if (accounts.outlook) providers.push(createOutlookProvider(accounts.outlook));
  return providers;
}

function connectedList(accounts: Accounts) {
  return (Object.entries(accounts) as [ProviderId, string | null][])
    .filter((entry): entry is [ProviderId, string] => entry[1] !== null)
    .map(([provider, account]) => ({ provider, account }));
}

/**
 * Connected accounts, the merged unread list (with queued changes applied), and
 * the mail actions with their sync state and undo.
 */
export function useInbox() {
  const [accounts, setAccounts] = useState<Accounts>({ gmail: null, outlook: null });
  const [serverMails, setServerMails] = useState<MailSummary[]>([]);
  const [fetchStartedAt, setFetchStartedAt] = useState(0);
  const [errors, setErrors] = useState<Errors>({});
  const [restoring, setRestoring] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState<ProviderId | null>(null);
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

  const load = useCallback(async (current: Accounts) => {
    accountsRef.current = current;
    setConnectedAccounts(current);
    setRefreshing(true);

    // Send queued changes first so the fresh list reflects them. Failures stay queued.
    await actionQueue.sync().catch(() => undefined);

    const startedAt = Date.now();
    const providers = providersFor(current);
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
        nextErrors[id] = describeError(id, result.reason);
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
      const restored: Accounts = {
        gmail: gmail.status === 'fulfilled' ? gmail.value : null,
        outlook: outlook.status === 'fulfilled' ? outlook.value : null,
      };
      if (savedRules.status === 'fulfilled') setRules(savedRules.value);

      const cached = await loadCachedMails(connectedList(restored)).catch(() => null);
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

  const connect = useCallback(
    async (provider: ProviderId) => {
      setBusy(provider);
      try {
        const email = await signIn[provider]();
        if (!email) return; // backed out of the sign-in screen
        const next = { ...accountsRef.current, [provider]: email };
        setAccounts(next);
        await load(next);
      } catch (error) {
        setErrors((prev) => ({ ...prev, [provider]: describeError(provider, error) }));
      } finally {
        setBusy(null);
      }
    },
    [load],
  );

  const disconnect = useCallback(
    async (provider: ProviderId) => {
      setBusy(provider);
      const account = accountsRef.current[provider];
      try {
        await signOut[provider]();
        if (account) await clearAccountMails(provider, account).catch(() => undefined);
      } finally {
        const next = { ...accountsRef.current, [provider]: null };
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
      const provider = targets[0].provider;
      setErrors((prev) => ({ ...prev, [provider]: `Couldn't save that change: ${describeError(provider, error)}` }));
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
