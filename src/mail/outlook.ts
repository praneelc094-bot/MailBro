import { discardMicrosoftAccessToken, getMicrosoftAccessToken } from '../auth/microsoft';
import { HttpError, isGone, query, requestJson, type RequestOptions } from '../lib/http';
import { mapLimit } from '../lib/mapLimit';
import type { ListOptions, MailProvider, MailSummary } from './types';

const GRAPH = 'https://graph.microsoft.com/v1.0';

/**
 * Outlook normally gives a mail a new id when it moves folders, which would break
 * undo and the offline queue. Immutable ids stay the same across moves.
 */
const IMMUTABLE_IDS = { Prefer: 'IdType="ImmutableId"' };

type GraphMessage = {
  id: string;
  subject: string | null;
  bodyPreview: string | null;
  receivedDateTime: string;
  from: { emailAddress: { name?: string; address?: string } } | null;
  /** Outlook's Focused Inbox split. */
  inferenceClassification?: 'focused' | 'other';
};

/** Call Microsoft Graph, retrying once with a fresh token if Graph says the token is stale. */
async function graph<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const withIds = { ...options, headers: { ...IMMUTABLE_IDS, ...options.headers } };
  try {
    return await requestJson<T>(GRAPH + path, await getMicrosoftAccessToken(), withIds);
  } catch (error) {
    if (error instanceof HttpError && error.status === 401) {
      discardMicrosoftAccessToken();
      return requestJson<T>(GRAPH + path, await getMicrosoftAccessToken(), withIds);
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

/** Move mails to a folder by its well-known name (inbox, archive, deleteditems). */
function moveTo(ids: string[], folder: 'inbox' | 'archive' | 'deleteditems') {
  return eachId(ids, (id) =>
    graph(`/me/messages/${id}/move`, { method: 'POST', body: { destinationId: folder } }),
  );
}

function setRead(ids: string[], isRead: boolean) {
  return eachId(ids, (id) => graph(`/me/messages/${id}`, { method: 'PATCH', body: { isRead } }));
}

function toSummary(message: GraphMessage, account: string): MailSummary {
  const address = message.from?.emailAddress.address ?? '';
  return {
    id: message.id,
    provider: 'outlook',
    account,
    fromName: message.from?.emailAddress.name || address || '(unknown sender)',
    fromAddress: address,
    subject: message.subject || '(no subject)',
    snippet: message.bodyPreview ?? '',
    receivedAt: Date.parse(message.receivedDateTime),
    category: message.inferenceClassification === 'other' ? 'other' : 'primary',
  };
}

export function createOutlookProvider(account: string): MailProvider {
  return {
    id: 'outlook',
    account,

    async list({ limit = 50 }: ListOptions = {}) {
      const params = query({
        // Graph only allows $orderby together with $filter when the ordered field is
        // filtered on first, hence the always-true receivedDateTime condition.
        $filter: 'receivedDateTime ge 1900-01-01T00:00:00Z and isRead eq false',
        $orderby: 'receivedDateTime desc',
        $select: 'id,subject,from,receivedDateTime,bodyPreview,inferenceClassification',
        $top: limit,
      });
      const page = await graph<{ value: GraphMessage[] }>(
        `/me/mailFolders/inbox/messages?${params}`,
      );
      return page.value.map((m) => toSummary(m, account));
    },

    async getText(id) {
      const message = await graph<{ body?: { content?: string } }>(`/me/messages/${id}?$select=body`, {
        // Ask for the body as plain text; keep immutable ids in the same Prefer header.
        headers: { Prefer: 'IdType="ImmutableId", outlook.body-content-type="text"' },
      });
      return message.body?.content ?? '';
    },

    // "Deleted Items" is Outlook's recoverable Trash; nothing is permanently deleted.
    trash: (ids) => moveTo(ids, 'deleteditems'),
    untrash: (ids) => moveTo(ids, 'inbox'),
    archive: (ids) => moveTo(ids, 'archive'),
    unarchive: (ids) => moveTo(ids, 'inbox'),
    markRead: (ids) => setRead(ids, true),
    markUnread: (ids) => setRead(ids, false),
  };
}
