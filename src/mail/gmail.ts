import { discardGoogleAccessToken, getGoogleAccessToken } from '../auth/google';
import { HttpError, isGone, query, requestJson, type RequestOptions } from '../lib/http';
import { mapLimit } from '../lib/mapLimit';
import { decodeBase64Utf8, decodeEntities, htmlToText, parseAddress } from '../lib/text';
import type { ListOptions, MailCategory, MailProvider, MailSummary } from './types';

const BASE = 'https://gmail.googleapis.com/gmail/v1/users/me';

type GmailListResponse = { messages?: { id: string }[] };

type GmailMessage = {
  id: string;
  labelIds?: string[];
  snippet?: string;
  internalDate?: string;
  payload?: { headers?: { name: string; value: string }[] };
};

/** Gmail's inbox tabs are labels on the message. No tab label means Primary. */
const TAB_LABELS: Record<string, MailCategory> = {
  CATEGORY_PERSONAL: 'primary',
  CATEGORY_UPDATES: 'updates',
  CATEGORY_SOCIAL: 'social',
  CATEGORY_FORUMS: 'forums',
  CATEGORY_PROMOTIONS: 'promotions',
};

function categoryOf(message: GmailMessage): MailCategory {
  for (const label of message.labelIds ?? []) {
    const category = TAB_LABELS[label];
    if (category) return category;
  }
  return 'primary';
}

type Gmail = <T>(path: string, options?: RequestOptions) => Promise<T>;

/** Call the Gmail API for one account, retrying once with a fresh token if Google says the token is stale. */
async function request<T>(account: string, path: string, options?: RequestOptions): Promise<T> {
  const token = await getGoogleAccessToken(account);
  try {
    return await requestJson<T>(BASE + path, token, options);
  } catch (error) {
    if (error instanceof HttpError && error.status === 401) {
      await discardGoogleAccessToken(token);
      return requestJson<T>(BASE + path, await getGoogleAccessToken(account), options);
    }
    throw error;
  }
}

/** Run `fn` for each id, 4 at a time, skipping mails that no longer exist. */
async function eachId(ids: string[], fn: (id: string) => Promise<unknown>): Promise<void> {
  await mapLimit(ids, 4, async (id) => {
    try {
      await fn(id);
    } catch (error) {
      if (!isGone(error)) throw error;
    }
  });
}

/** Add/remove labels on many mails in one call; falls back to one-by-one if an id is bad. */
async function modifyLabels(gmail: Gmail, ids: string[], change: { add?: string[]; remove?: string[] }) {
  if (ids.length === 0) return;
  const labels = { addLabelIds: change.add ?? [], removeLabelIds: change.remove ?? [] };
  try {
    await gmail('/messages/batchModify', { method: 'POST', body: { ids, ...labels } });
  } catch (error) {
    const badId = error instanceof HttpError && (error.status === 400 || error.status === 404);
    if (!badId || ids.length === 1) {
      if (isGone(error)) return;
      throw error;
    }
    await eachId(ids, (id) => gmail(`/messages/${id}/modify`, { method: 'POST', body: labels }));
  }
}

type GmailPart = {
  mimeType?: string;
  body?: { data?: string };
  parts?: GmailPart[];
};

/** First part of the given type that has inline data, searching nested multiparts. */
function findPart(part: GmailPart | undefined, mimeType: string): GmailPart | undefined {
  if (!part) return undefined;
  if (part.mimeType === mimeType && part.body?.data) return part;
  for (const child of part.parts ?? []) {
    const found = findPart(child, mimeType);
    if (found) return found;
  }
  return undefined;
}

function header(message: GmailMessage, name: string): string {
  const wanted = name.toLowerCase();
  return message.payload?.headers?.find((h) => h.name.toLowerCase() === wanted)?.value ?? '';
}

function toSummary(message: GmailMessage, account: string): MailSummary {
  const from = parseAddress(header(message, 'From'));
  return {
    id: message.id,
    provider: 'gmail',
    account,
    fromName: from.name,
    fromAddress: from.address,
    subject: header(message, 'Subject') || '(no subject)',
    snippet: decodeEntities(message.snippet ?? ''),
    receivedAt: Number(message.internalDate ?? 0),
    category: categoryOf(message),
  };
}

export function createGmailProvider(account: string): MailProvider {
  const gmail: Gmail = (path, options) => request(account, path, options);
  return {
    id: 'gmail',
    account,

    async list({ limit = 50 }: ListOptions = {}) {
      const list = await gmail<GmailListResponse>(
        `/messages?${query({ q: 'is:unread in:inbox', maxResults: limit })}`,
      );
      // The list call returns ids only; fetch headers for each, 8 at a time.
      const messages = await mapLimit(list.messages ?? [], 8, ({ id }) =>
        gmail<GmailMessage>(
          `/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject`,
        ),
      );
      return messages
        .map((m) => toSummary(m, account))
        .sort((a, b) => b.receivedAt - a.receivedAt);
    },

    async getText(id) {
      const message = await gmail<{ snippet?: string; payload?: GmailPart }>(`/messages/${id}?format=full`);
      const plain = findPart(message.payload, 'text/plain');
      if (plain?.body?.data) return decodeBase64Utf8(plain.body.data);
      const html = findPart(message.payload, 'text/html');
      if (html?.body?.data) return htmlToText(decodeBase64Utf8(html.body.data));
      return decodeEntities(message.snippet ?? '');
    },

    // Gmail's trash endpoint moves to Trash (auto-emptied after 30 days). The
    // permanent delete endpoints are deliberately never used.
    trash: (ids) => eachId(ids, (id) => gmail(`/messages/${id}/trash`, { method: 'POST' })),

    async untrash(ids) {
      await eachId(ids, (id) => gmail(`/messages/${id}/untrash`, { method: 'POST' }));
      // Make sure they land back in the inbox, not only out of Trash.
      await modifyLabels(gmail, ids, { add: ['INBOX'] });
    },

    archive: (ids) => modifyLabels(gmail, ids, { remove: ['INBOX'] }),
    unarchive: (ids) => modifyLabels(gmail, ids, { add: ['INBOX'] }),
    markRead: (ids) => modifyLabels(gmail, ids, { remove: ['UNREAD'] }),
    markUnread: (ids) => modifyLabels(gmail, ids, { add: ['UNREAD'] }),
  };
}
