import { getDatabase } from '../db/database';
import type { MailCategory, MailSummary, ProviderId } from './types';

type Row = {
  provider: string;
  account: string;
  id: string;
  from_name: string;
  from_address: string;
  subject: string;
  snippet: string;
  received_at: number;
  category: string;
  fetched_at: number;
};

function toMail(row: Row): MailSummary {
  return {
    id: row.id,
    provider: row.provider as ProviderId,
    account: row.account,
    fromName: row.from_name,
    fromAddress: row.from_address,
    subject: row.subject,
    snippet: row.snippet,
    receivedAt: row.received_at,
    category: row.category as MailCategory,
  };
}

export type CachedMails = {
  mails: MailSummary[];
  /** When the oldest of these lists was fetched (0 if nothing is cached). */
  fetchedAt: number;
};

/** The last unread list saved for the given accounts. Shown at start and while offline. */
export async function loadCachedMails(
  accounts: { provider: ProviderId; account: string }[],
): Promise<CachedMails> {
  if (accounts.length === 0) return { mails: [], fetchedAt: 0 };
  const db = await getDatabase();
  const where = accounts.map(() => '(provider = ? AND account = ?)').join(' OR ');
  const rows = await db.getAllAsync<Row>(
    `SELECT * FROM mail_cache WHERE ${where} ORDER BY received_at DESC`,
    accounts.flatMap((a) => [a.provider, a.account]),
  );
  const fetchedAt = rows.length === 0 ? 0 : Math.min(...rows.map((r) => r.fetched_at));
  return { mails: rows.map(toMail), fetchedAt };
}

/** Replace one account's cached unread list with a freshly fetched one. */
export async function saveAccountMails(
  provider: ProviderId,
  account: string,
  mails: MailSummary[],
  fetchedAt: number,
): Promise<void> {
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM mail_cache WHERE provider = ? AND account = ?', provider, account);
    for (const m of mails) {
      await db.runAsync(
        `INSERT OR REPLACE INTO mail_cache
           (provider, account, id, from_name, from_address, subject, snippet, received_at, category, fetched_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [provider, account, m.id, m.fromName, m.fromAddress, m.subject, m.snippet, m.receivedAt, m.category, fetchedAt],
      );
    }
  });
}

/** Forget an account's cached mail, e.g. when it is disconnected. */
export async function clearAccountMails(provider: ProviderId, account: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM mail_cache WHERE provider = ? AND account = ?', provider, account);
}
