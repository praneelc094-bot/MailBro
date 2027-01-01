import { isSameAccount, type Account } from '../mail/accounts';
import { createGmailProvider } from '../mail/gmail';
import { createOutlookProvider } from '../mail/outlook';
import type { MailProvider, ProviderId } from '../mail/types';
import { ActionQueue } from './queue';
import { sqliteActionStore } from './sqliteStore';

let connected: Account[] = [];

/** Tell the queue which accounts are signed in, so it only sends for those. */
export function setConnectedAccounts(accounts: Account[]) {
  connected = accounts;
}

function providerFor(provider: ProviderId, account: string): MailProvider | null {
  if (!connected.some((a) => isSameAccount(a, { provider, account }))) return null;
  return provider === 'gmail' ? createGmailProvider(account) : createOutlookProvider(account);
}

/** The app's one action queue / undo log. */
export const actionQueue = new ActionQueue(sqliteActionStore, providerFor);
