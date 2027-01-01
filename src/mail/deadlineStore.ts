import { getDatabase } from '../db/database';
import type { Deadline } from './deadline';
import { mailKey, type MailSummary, type ProviderId } from './types';

/** Results older than this are dropped; their mails are long gone from the unread list. */
const KEEP_MS = 30 * 24 * 60 * 60 * 1000;

/** Every mail already checked, keyed by mailKey(). Null means it has no deadline. */
export async function loadDeadlines(now = Date.now()): Promise<Map<string, Deadline | null>> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM deadlines WHERE checked_at < ?', now - KEEP_MS);
  const rows = await db.getAllAsync<{
    provider: ProviderId;
    account: string;
    id: string;
    due_at: number | null;
    has_time: number;
  }>(
    'SELECT provider, account, id, due_at, has_time FROM deadlines',
  );
  return new Map(
    rows.map((r) => [
      mailKey(r),
      r.due_at === null ? null : { at: r.due_at, hasTime: r.has_time === 1 },
    ]),
  );
}

export async function saveDeadline(
  mail: Pick<MailSummary, 'provider' | 'account' | 'id'>,
  deadline: Deadline | null,
  now = Date.now(),
): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    `INSERT OR REPLACE INTO deadlines (provider, account, id, due_at, has_time, checked_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [mail.provider, mail.account, mail.id, deadline?.at ?? null, deadline?.hasTime ? 1 : 0, now],
  );
}
