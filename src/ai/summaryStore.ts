import { getDatabase } from '../db/database';
import { mailKey, type MailSummary } from '../mail/types';

/** Summaries older than this are dropped; their mails are long gone from the unread list. */
const KEEP_MS = 30 * 24 * 60 * 60 * 1000;

/** All saved summaries, keyed by mailKey(). */
export async function loadSummaries(now = Date.now()): Promise<Map<string, string>> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM summaries WHERE created_at < ?', now - KEEP_MS);
  const rows = await db.getAllAsync<{ provider: string; id: string; summary: string }>(
    'SELECT provider, id, summary FROM summaries',
  );
  return new Map(rows.map((r) => [mailKey({ provider: r.provider as MailSummary['provider'], id: r.id }), r.summary]));
}

export async function saveSummary(
  mail: Pick<MailSummary, 'provider' | 'account' | 'id'>,
  summary: string,
  model: string,
  now = Date.now(),
): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    `INSERT OR REPLACE INTO summaries (provider, account, id, summary, model, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [mail.provider, mail.account, mail.id, summary, model, now],
  );
}

/** Forget every summary, e.g. after removing the model. */
export async function clearSummaries(): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM summaries');
}
