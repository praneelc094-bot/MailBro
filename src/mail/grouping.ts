import type { SenderRule } from './senderRules';
import type { MailCategory, MailSummary } from './types';

/** Groups are always shown in this order. */
export const CATEGORY_ORDER: MailCategory[] = ['primary', 'updates', 'social', 'forums', 'promotions', 'other'];

export const CATEGORY_LABEL: Record<MailCategory, string> = {
  primary: 'Primary',
  updates: 'Updates',
  social: 'Social',
  forums: 'Forums',
  promotions: 'Promotions',
  other: 'Other',
};

export type SenderCount = { name: string; address: string; count: number };

export type MailGroup = {
  category: MailCategory;
  label: string;
  /** Newest first. */
  mails: MailSummary[];
  /** Who sent them, most mails first. */
  senders: SenderCount[];
};

export function domainOf(address: string): string {
  const at = address.lastIndexOf('@');
  return at < 0 ? '' : address.slice(at + 1).toLowerCase();
}

/**
 * The category a sender rule puts this address in, if any. An exact address rule
 * beats a domain rule, and a closer domain beats a parent one
 * (mail.amazon.in before amazon.in).
 */
export function ruleCategory(address: string, rules: ReadonlyMap<string, MailCategory>): MailCategory | undefined {
  const exact = rules.get(address.toLowerCase());
  if (exact) return exact;
  // Walk up the domain, stopping before a bare top-level domain like "in".
  for (let domain = domainOf(address); domain.includes('.'); domain = domain.slice(domain.indexOf('.') + 1)) {
    const hit = rules.get(domain);
    if (hit) return hit;
  }
  return undefined;
}

export function countSenders(mails: MailSummary[]): SenderCount[] {
  const byAddress = new Map<string, SenderCount>();
  for (const mail of mails) {
    const key = mail.fromAddress.toLowerCase();
    const existing = byAddress.get(key);
    if (existing) existing.count++;
    else byAddress.set(key, { name: mail.fromName, address: mail.fromAddress, count: 1 });
  }
  return [...byAddress.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/** Sort mails into category groups, applying the user's sender rules first. Empty groups are left out. */
export function groupMails(mails: MailSummary[], rules: SenderRule[]): MailGroup[] {
  const ruleMap = new Map(rules.map((r) => [r.match, r.category]));
  const buckets = new Map<MailCategory, MailSummary[]>();
  for (const mail of mails) {
    // Mails saved by older versions (in the undo log) have no category: treat as primary.
    const category = ruleCategory(mail.fromAddress, ruleMap) ?? mail.category ?? 'primary';
    buckets.set(category, [...(buckets.get(category) ?? []), mail]);
  }
  return CATEGORY_ORDER.filter((c) => buckets.has(c)).map((category) => {
    const groupMails = buckets.get(category)!.sort((a, b) => b.receivedAt - a.receivedAt);
    return {
      category,
      label: CATEGORY_LABEL[category],
      mails: groupMails,
      senders: countSenders(groupMails),
    };
  });
}

/** "Amazon, Swiggy (2), Myntra and 3 more" — for headers and the batch confirmation. */
export function describeSenders(senders: SenderCount[], max = 3): string {
  const named = senders
    .slice(0, max)
    .map((s) => (s.count > 1 ? `${s.name} (${s.count})` : s.name));
  const rest = senders.length - named.length;
  return rest > 0 ? `${named.join(', ')} and ${rest} more` : named.join(', ');
}
