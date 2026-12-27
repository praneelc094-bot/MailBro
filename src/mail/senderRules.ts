import { getDatabase } from '../db/database';
import type { MailCategory } from './types';

/**
 * "Always put mail from X in category Y". `match` is either a full address
 * (`store-news@amazon.in`) or a domain (`amazon.in`, which also covers
 * subdomains like `mail.amazon.in`). Always stored lower-case.
 */
export type SenderRule = { match: string; category: MailCategory; createdAt: number };

export async function loadSenderRules(): Promise<SenderRule[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{ match: string; category: string; created_at: number }>(
    'SELECT match, category, created_at FROM sender_rules ORDER BY created_at DESC',
  );
  return rows.map((r) => ({ match: r.match, category: r.category as MailCategory, createdAt: r.created_at }));
}

/** Add a rule, or change the category of an existing one for the same sender. */
export async function saveSenderRule(match: string, category: MailCategory): Promise<SenderRule> {
  const rule = { match: match.trim().toLowerCase(), category, createdAt: Date.now() };
  const db = await getDatabase();
  await db.runAsync(
    'INSERT OR REPLACE INTO sender_rules (match, category, created_at) VALUES (?, ?, ?)',
    rule.match,
    rule.category,
    rule.createdAt,
  );
  return rule;
}

export async function deleteSenderRule(match: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM sender_rules WHERE match = ?', match.toLowerCase());
}
