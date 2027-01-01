export type ProviderId = 'gmail' | 'outlook';

/**
 * The group a mail is sorted into. Gmail's inbox tabs map straight across;
 * Outlook's Focused/Other become primary/other. Sender rules can override.
 */
export type MailCategory = 'primary' | 'updates' | 'social' | 'forums' | 'promotions' | 'other';

/** One mail as shown in the unified inbox. Same shape for Gmail and Outlook. */
export type MailSummary = {
  /** The provider's own message id. Unique only within one account. */
  id: string;
  provider: ProviderId;
  /** Email address of the signed-in account this mail belongs to. */
  account: string;
  fromName: string;
  fromAddress: string;
  subject: string;
  snippet: string;
  /** Epoch milliseconds. */
  receivedAt: number;
  /** The category the provider itself gave the mail (before sender rules). */
  category: MailCategory;
};

export type ListOptions = {
  /** Most mails to return. Defaults to 50. */
  limit?: number;
};

/** Something done to mail. The first three take mail out of the unread inbox; the rest undo them. */
export type ActionKind = 'trash' | 'archive' | 'markRead' | 'untrash' | 'unarchive' | 'markUnread';

export const INVERSE_ACTION: Record<ActionKind, ActionKind> = {
  trash: 'untrash',
  archive: 'unarchive',
  markRead: 'markUnread',
  untrash: 'trash',
  unarchive: 'archive',
  markUnread: 'markRead',
};

/** True for actions that remove mail from the unread inbox list. */
export function removesFromInbox(kind: ActionKind): boolean {
  return kind === 'trash' || kind === 'archive' || kind === 'markRead';
}

/**
 * One interface over Gmail and Outlook. Action methods take several ids so a
 * whole group can be handled in one go, and ignore mails that no longer exist.
 */
export interface MailProvider {
  readonly id: ProviderId;
  readonly account: string;
  /** Unread mails in the inbox, newest first. */
  list(options?: ListOptions): Promise<MailSummary[]>;
  /** A mail's body as plain text, for summarising on the phone. Not stored. */
  getText(id: string): Promise<string>;
  /** Move to Trash. Recoverable; never deletes permanently. */
  trash(ids: string[]): Promise<void>;
  /** Take out of the inbox but keep. */
  archive(ids: string[]): Promise<void>;
  markRead(ids: string[]): Promise<void>;
  /** Undo `trash`: back from Trash into the inbox. */
  untrash(ids: string[]): Promise<void>;
  /** Undo `archive`: back into the inbox. */
  unarchive(ids: string[]): Promise<void>;
  markUnread(ids: string[]): Promise<void>;
}

export function runAction(provider: MailProvider, kind: ActionKind, ids: string[]): Promise<void> {
  switch (kind) {
    case 'trash':
      return provider.trash(ids);
    case 'archive':
      return provider.archive(ids);
    case 'markRead':
      return provider.markRead(ids);
    case 'untrash':
      return provider.untrash(ids);
    case 'unarchive':
      return provider.unarchive(ids);
    case 'markUnread':
      return provider.markUnread(ids);
  }
}

/** Tells mails apart across all accounts. */
export function mailKey(mail: Pick<MailSummary, 'provider' | 'account' | 'id'>): string {
  return `${mail.provider}:${mail.account}:${mail.id}`;
}
