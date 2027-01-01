import { getDatabase } from '../db/database';
import { HttpError } from '../lib/http';
import type { MailProvider, MailSummary, ProviderId } from '../mail/types';
import { ActionQueue } from './queue';
import { sqliteActionStore } from './sqliteStore';

jest.mock('expo-sqlite', () => jest.requireActual('../testing/expoSqlite'));

const MINUTE = 60_000;
let now: number;
let online: boolean;
/** What reached the server, e.g. "gmail trash a,b". */
let sent: string[];
let refuse: Error | null;

function mail(id: string, provider: ProviderId = 'gmail'): MailSummary {
  return {
    id,
    provider,
    account: `me@${provider}`,
    fromName: 'Shop',
    fromAddress: 'news@shop.in',
    subject: id,
    snippet: '',
    receivedAt: 1000,
    category: 'promotions',
  };
}

function provider(id: ProviderId, account: string): MailProvider {
  const call = (name: string) => async (ids: string[]) => {
    if (!online) throw new TypeError('Network request failed');
    if (refuse) throw refuse;
    sent.push(`${id} ${name} ${ids.join(',')}`);
  };
  return {
    id,
    account,
    list: async () => [],
    getText: async () => '',
    trash: call('trash'),
    archive: call('archive'),
    markRead: call('markRead'),
    untrash: call('untrash'),
    unarchive: call('unarchive'),
    markUnread: call('markUnread'),
  };
}

/** A queue as it is after the app has just been opened, on the same saved data. */
const openApp = () => new ActionQueue(sqliteActionStore, provider, () => now);
const ids = (mails: MailSummary[]) => mails.map((m) => m.id).sort();

beforeEach(async () => {
  now = 1_000_000_000;
  online = true;
  sent = [];
  refuse = null;
  await (await getDatabase()).runAsync('DELETE FROM actions');
});

test('hides mails at once and sends the action to the server', async () => {
  const queue = openApp();
  await queue.perform('trash', [mail('a'), mail('b')]);
  expect(ids(queue.overlay([mail('a'), mail('b'), mail('c')], now))).toEqual(['c']);
  await queue.sync();
  expect(sent).toEqual(['gmail trash a,b']);
  expect(queue.pending).toHaveLength(0);
});

test('a group from both accounts goes to each server separately', async () => {
  const queue = openApp();
  await queue.perform('archive', [mail('a'), mail('b', 'outlook'), mail('c')]);
  await queue.sync();
  expect(sent.sort()).toEqual(['gmail archive a,c', 'outlook archive b']);
});

test('an offline action survives closing the app and is sent later, once', async () => {
  online = false;
  const before = openApp();
  await before.perform('trash', [mail('a')]);
  await before.sync();

  const after = openApp();
  await after.load();
  expect(ids(after.overlay([mail('a')], now))).toEqual([]);
  expect(after.pending).toHaveLength(1);

  online = true;
  await after.sync();
  await after.sync();
  expect(sent).toEqual(['gmail trash a']);
});

test('offline actions are sent in the order they were made', async () => {
  online = false;
  const queue = openApp();
  await queue.perform('markRead', [mail('a')]);
  await queue.perform('archive', [mail('a')]);
  await queue.sync();
  online = true;
  await queue.sync();
  expect(sent).toEqual(['gmail markRead a', 'gmail archive a']);
});

test('undo before sending cancels it, so the server never hears of it', async () => {
  online = false;
  const queue = openApp();
  const [action] = await queue.perform('trash', [mail('a')]);
  await queue.sync();
  expect(await queue.undo(action.id)).toBe(true);
  online = true;
  await queue.sync();
  expect(sent).toEqual([]);
  expect(ids(queue.overlay([mail('a')], now))).toEqual(['a']);
});

test('undo after sending reverses it on the server, and only once', async () => {
  const queue = openApp();
  const [action] = await queue.perform('trash', [mail('a')]);
  await queue.sync();
  expect(await queue.undo(action.id)).toBe(true);
  await queue.sync();
  expect(sent).toEqual(['gmail trash a', 'gmail untrash a']);
  expect(await queue.undo(action.id)).toBe(false);
  // The server's list hasn't caught up yet: the mail is shown from the undo log.
  expect(ids(queue.overlay([], now))).toEqual(['a']);
});

test('undo still works after the app was closed', async () => {
  const before = openApp();
  const [action] = await before.perform('archive', [mail('a')]);
  await before.sync();
  const after = openApp();
  expect(await after.undo(action.id)).toBe(true);
  await after.sync();
  expect(sent).toEqual(['gmail archive a', 'gmail unarchive a']);
});

test('a refused action is reported, not retried, and the mail comes back', async () => {
  refuse = new HttpError(403, '{"error":{"message":"No permission"}}', 'https://gmail.googleapis.com/x');
  const queue = openApp();
  await queue.perform('trash', [mail('a')]);
  await queue.sync();
  expect(queue.pending).toHaveLength(0);
  expect(queue.failures).toHaveLength(1);
  expect(ids(queue.overlay([mail('a')], now))).toEqual(['a']);
  await queue.dismissFailures();
  expect(queue.failures).toHaveLength(0);
});

describe('reopening the app offline, with the list saved before the action', () => {
  const savedList = [mail('a'), mail('b')];

  test('mails already handled stay away', async () => {
    const fetchedAt = now;
    const before = openApp();
    now += 10 * MINUTE;
    await before.perform('trash', [mail('a')]);
    await before.sync();

    now += 60 * MINUTE;
    online = false;
    const after = openApp();
    await after.loadDoneSince(fetchedAt);
    expect(ids(after.overlay(savedList, fetchedAt))).toEqual(['b']);
  });

  test('mails handled and then undone are still shown', async () => {
    const fetchedAt = now;
    const before = openApp();
    now += 10 * MINUTE;
    const [action] = await before.perform('trash', [mail('a')]);
    await before.sync();
    await before.undo(action.id);
    await before.sync();

    const after = openApp();
    await after.loadDoneSince(fetchedAt);
    expect(ids(after.overlay(savedList, fetchedAt))).toEqual(['a', 'b']);
  });

  test('actions from long before the list was saved are left out', async () => {
    const before = openApp();
    await before.perform('archive', [mail('a')]);
    await before.sync();

    now += 60 * MINUTE;
    const after = openApp();
    await after.loadDoneSince(now);
    // It was moved back to the inbox elsewhere since, so the newer list wins.
    expect(ids(after.overlay(savedList, now))).toEqual(['a', 'b']);
  });
});

test('the same id in two accounts is two different mails', async () => {
  const queue = openApp();
  const mine = mail('a');
  const other = { ...mail('a'), account: 'other@gmail' };
  await queue.perform('trash', [mine]);
  await queue.sync();
  expect(queue.overlay([mine, other], now)).toEqual([other]);
  const both = await queue.perform('archive', [mine, other]);
  expect(both.map((r) => r.account)).toEqual(['me@gmail', 'other@gmail']);
});
