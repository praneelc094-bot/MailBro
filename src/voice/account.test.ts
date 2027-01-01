import type { Account } from '../mail/accounts';
import { takeAccount } from './account';

const me: Account = { provider: 'gmail', account: 'asha.k@gmail.com' };
const college: Account = { provider: 'gmail', account: 'rk21@abc.ac.in' };
const shop: Account = { provider: 'outlook', account: 'sales@shop.in' };
const all = [me, college, shop];
const senders = ['Google Accounts', 'Amazon'].map((name) => ({ name, address: `${name}@x.in`, count: 1 }));
const take = (text: string, accounts = all) => takeAccount(text, accounts, senders);

test.each<[string, string, Account | 'this' | 'all']>([
  ['delete only this mail of this account', 'delete only this mail', 'this'],
  ['delete promotions in my college account', 'delete promotions', college],
  ['delete college account promotions', 'delete promotions', college],
  ['archive updates from the second account', 'archive updates', college],
  ['archive updates in account number three', 'archive updates', shop],
  ["what's new in my personal account", "what's new", me],
  ['read mails in my gmail account', 'read mails', me],
  ['read mails in my outlook account', 'read mails', shop],
  ['delete all in my work account except amazon', 'delete all except amazon', shop],
  ['delete all except amazon in my work account', 'delete all except amazon', shop],
  ['read asha k account', 'read', me],
  ['delete promotions from all my accounts', 'delete promotions', 'all'],
  ['delete promotions in both accounts', 'delete promotions', 'all'],
])('finds the account: %s', (text, rest, where) => {
  expect(take(text)).toEqual({ rest, where });
});

test.each([
  'delete all in my bank account',
  'delete all from my account',
  'delete all in my google account', // there are two
  'delete all in my other account',
  'delete all in the ninth account',
  'delete all except my college account',
  'delete all except the ones in my college account',
  'delete all but not in my college account',
  'delete all in my college and personal accounts',
  'delete all in my college account and my personal account',
  'delete all in my [unk] account',
])('unclear, so nothing is left out of it: %s', (text) => {
  expect(take(text)).toEqual({ rest: text, where: 'unknown' });
});

test.each([
  'delete promotions',
  'delete mails about my bank account',
  'delete mails about my google account',
  'read the mail from google accounts',
])('not about a mail account: %s', (text) => {
  expect(take(text)).toEqual({ rest: text, where: null });
});

test('with one account, "my account" is that one', () => {
  expect(take('delete promotions in my account', [me]).where).toBe(me);
});
