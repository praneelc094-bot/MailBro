import type { ActionKind, MailSummary, ProviderId } from '../mail/types';

/**
 * pending   — done on the phone, not yet confirmed by Gmail/Outlook
 * done      — confirmed by the server
 * failed    — the server refused it for good (e.g. no permission); not retried
 * cancelled — undone before it ever reached the server
 */
export type ActionStatus = 'pending' | 'done' | 'failed' | 'cancelled';

/** One entry in the action queue, which doubles as the undo log. */
export type ActionRecord = {
  id: number;
  kind: ActionKind;
  provider: ProviderId;
  account: string;
  /** Snapshot of the mails acted on, so undo can put them back on screen even offline. */
  mails: MailSummary[];
  status: ActionStatus;
  /** The action this one reverses, if it is an undo. */
  undoOf: number | null;
  /** The action that reversed this one, if it has been undone. */
  undoneBy: number | null;
  attempts: number;
  /** Why the last attempt didn't go through. */
  lastError: string | null;
  /** The user has seen and dismissed this failure. */
  dismissed: boolean;
  createdAt: number;
  /** When it reached a final state (done, failed or cancelled). */
  settledAt: number | null;
};

export type NewActionRecord = Omit<ActionRecord, 'id'>;
export type ActionPatch = Partial<NewActionRecord>;

/** Where the queue keeps its records. SQLite on the phone; in memory in tests. */
export interface ActionStore {
  /** Pending actions and undismissed failures, oldest first. */
  loadOpen(): Promise<ActionRecord[]>;
  /** Actions the server confirmed at or after `time`, oldest first. */
  loadDoneSince(time: number): Promise<ActionRecord[]>;
  get(id: number): Promise<ActionRecord | null>;
  insert(record: NewActionRecord): Promise<number>;
  update(id: number, patch: ActionPatch): Promise<void>;
}
