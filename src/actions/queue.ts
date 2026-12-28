import { singleFlight } from '../lib/concurrency';
import { isRetryable } from '../lib/http';
import {
  INVERSE_ACTION,
  mailKey,
  removesFromInbox,
  runAction,
  type ActionKind,
  type MailProvider,
  type MailSummary,
  type ProviderId,
} from '../mail/types';
import type { ActionPatch, ActionRecord, ActionStore, NewActionRecord } from './types';

/** Returns the provider for a signed-in account, or null if that account isn't connected now. */
export type ProviderLookup = (provider: ProviderId, account: string) => MailProvider | null;

/**
 * Server mail lists can lag a little behind a change (Gmail's search index takes
 * a few seconds). Changes this recent are still applied on top of a fresh list.
 */
const SETTLE_GRACE_MS = 2 * 60 * 1000;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Mail actions are applied on screen at once, saved, and sent to Gmail/Outlook in
 * order. Network trouble leaves them queued for the next sync; undo cancels an
 * action that hasn't been sent yet, or queues its reverse if it has.
 */
export class ActionQueue {
  private readonly actions = new Map<number, ActionRecord>();
  private readonly listeners = new Set<() => void>();
  private loaded: Promise<void> | null = null;
  private inFlight: { id: number; settled: Promise<void> } | null = null;
  private version = 0;

  constructor(
    private readonly store: ActionStore,
    private readonly providerFor: ProviderLookup,
    private readonly now: () => number = Date.now,
  ) {}

  /** Read unfinished actions from storage. Safe to call repeatedly. */
  load(): Promise<void> {
    this.loaded ??= (async () => {
      for (const record of await this.store.loadOpen()) {
        this.actions.set(record.id, record);
      }
      this.emit();
    })();
    return this.loaded;
  }

  /**
   * Read back actions confirmed since a saved mail list was fetched. That list still
   * holds the mails they removed, so without them those mails would reappear when
   * the app is reopened offline.
   */
  async loadDoneSince(fetchStartedAt: number): Promise<void> {
    await this.load();
    for (const record of await this.store.loadDoneSince(fetchStartedAt - SETTLE_GRACE_MS)) {
      if (!this.actions.has(record.id)) this.actions.set(record.id, record);
    }
    this.emit();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Changes whenever anything in the queue does; for useSyncExternalStore. */
  getVersion = (): number => this.version;

  private emit() {
    this.version++;
    for (const listener of this.listeners) listener();
  }

  private sorted(): ActionRecord[] {
    return [...this.actions.values()].sort((a, b) => a.id - b.id);
  }

  /** Actions waiting to reach the server, oldest first. */
  get pending(): ActionRecord[] {
    return this.sorted().filter((a) => a.status === 'pending');
  }

  /** Actions the server refused that the user hasn't dismissed yet. */
  get failures(): ActionRecord[] {
    return this.sorted().filter((a) => a.status === 'failed' && !a.dismissed);
  }

  private async add(fields: Pick<NewActionRecord, 'kind' | 'provider' | 'account' | 'mails' | 'undoOf'>) {
    const record: NewActionRecord = {
      ...fields,
      status: 'pending',
      undoneBy: null,
      attempts: 0,
      lastError: null,
      dismissed: false,
      createdAt: this.now(),
      settledAt: null,
    };
    const id = await this.store.insert(record);
    const saved: ActionRecord = { id, ...record };
    this.actions.set(id, saved);
    return saved;
  }

  private async update(id: number, patch: ActionPatch): Promise<ActionRecord> {
    const current = this.actions.get(id) ?? (await this.store.get(id));
    if (!current) throw new Error(`Unknown action ${id}`);
    const next = { ...current, ...patch };
    this.actions.set(id, next);
    await this.store.update(id, patch);
    return next;
  }

  /**
   * Do something to some mails: shown at once, then sent to the server. Mails from
   * different accounts become separate actions. Returns the new action records.
   */
  async perform(kind: ActionKind, mails: MailSummary[]): Promise<ActionRecord[]> {
    await this.load();
    const byAccount = new Map<string, MailSummary[]>();
    for (const mail of mails) {
      const key = `${mail.provider}\n${mail.account}`;
      byAccount.set(key, [...(byAccount.get(key) ?? []), mail]);
    }
    const records: ActionRecord[] = [];
    for (const group of byAccount.values()) {
      const { provider, account } = group[0];
      records.push(await this.add({ kind, provider, account, mails: group, undoOf: null }));
    }
    this.emit();
    void this.sync();
    return records;
  }

  /**
   * Undo an action. Not sent yet: it's cancelled and nothing goes to the server.
   * Already sent: its reverse is queued. Returns false if there's nothing to undo.
   */
  async undo(id: number): Promise<boolean> {
    await this.load();
    // If it is being sent right now, wait to see whether it got through.
    if (this.inFlight?.id === id) await this.inFlight.settled;

    const record = this.actions.get(id) ?? (await this.store.get(id));
    if (!record || record.undoneBy !== null) return false;

    if (record.status === 'pending') {
      await this.update(id, { status: 'cancelled', settledAt: this.now() });
      this.emit();
      return true;
    }
    if (record.status !== 'done') return false; // failed or cancelled: nothing to reverse

    const reverse = await this.add({
      kind: INVERSE_ACTION[record.kind],
      provider: record.provider,
      account: record.account,
      mails: record.mails,
      undoOf: record.id,
    });
    await this.update(id, { undoneBy: reverse.id });
    this.emit();
    void this.sync();
    return true;
  }

  async dismissFailures(): Promise<void> {
    for (const failure of this.failures) {
      await this.update(failure.id, { dismissed: true });
    }
    this.emit();
  }

  /**
   * Send pending actions to the server, oldest first. Each account's actions go in
   * order: if one can't be sent right now, the rest for that account wait too.
   * Overlapping calls share one run.
   */
  sync = singleFlight(async () => {
    await this.load();
    const blocked = new Set<string>();
    const attempted = new Set<number>();
    const accountOf = (a: ActionRecord) => `${a.provider}\n${a.account}`;

    // Re-read the queue each round, so actions added mid-sync are sent in this run,
    // and ones cancelled by an undo while earlier ones were sending are skipped.
    for (;;) {
      const record = this.pending.find((a) => !attempted.has(a.id) && !blocked.has(accountOf(a)));
      if (!record) break;
      const { id } = record;
      attempted.add(id);
      const accountKey = accountOf(record);

      const provider = this.providerFor(record.provider, record.account);
      if (!provider) {
        blocked.add(accountKey);
        const waiting = `Waiting for ${record.account} to be connected.`;
        if (record.lastError !== waiting) {
          await this.update(id, { lastError: waiting });
          this.emit();
        }
        continue;
      }

      let settle!: () => void;
      this.inFlight = { id, settled: new Promise<void>((resolve) => (settle = resolve)) };
      try {
        await runAction(provider, record.kind, record.mails.map((m) => m.id));
        await this.update(id, {
          status: 'done',
          attempts: record.attempts + 1,
          lastError: null,
          settledAt: this.now(),
        });
      } catch (error) {
        if (isRetryable(error)) {
          blocked.add(accountKey);
          await this.update(id, { attempts: record.attempts + 1, lastError: errorMessage(error) });
        } else {
          await this.update(id, {
            status: 'failed',
            attempts: record.attempts + 1,
            lastError: errorMessage(error),
            settledAt: this.now(),
          });
        }
      } finally {
        this.inFlight = null;
        settle();
        this.emit();
      }
    }
  });

  /**
   * The list to show: the server's unread mails with local changes applied that
   * the server list doesn't reflect yet (still queued, or confirmed only moments
   * before or after the list was fetched).
   */
  overlay(serverMails: MailSummary[], fetchStartedAt: number): MailSummary[] {
    const hidden = new Set<string>();
    const restored = new Map<string, MailSummary>();

    for (const action of this.sorted()) {
      const counts =
        action.status === 'pending' ||
        (action.status === 'done' && (action.settledAt ?? 0) >= fetchStartedAt - SETTLE_GRACE_MS);
      if (!counts) continue;

      for (const mail of action.mails) {
        const key = mailKey(mail);
        if (removesFromInbox(action.kind)) {
          hidden.add(key);
          restored.delete(key);
        } else {
          hidden.delete(key);
          restored.set(key, mail);
        }
      }
    }

    const shown = serverMails.filter((mail) => !hidden.has(mailKey(mail)));
    const onScreen = new Set(shown.map(mailKey));
    for (const [key, mail] of restored) {
      if (!onScreen.has(key)) shown.push(mail);
    }
    return shown.sort((a, b) => b.receivedAt - a.receivedAt);
  }
}
