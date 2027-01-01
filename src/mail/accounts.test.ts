import { accountsOf, isSameAccount, shortName, type Account } from './accounts';

const gmail = (account: string): Account => ({ provider: 'gmail', account });

test('accounts are told apart by provider and address', () => {
  expect(isSameAccount(gmail('Me@x.in'), gmail('me@x.in'))).toBe(true);
  expect(isSameAccount(gmail('me@x.in'), { provider: 'outlook', account: 'me@x.in' })).toBe(false);
  expect(accountsOf([gmail('a@x.in'), gmail('b@x.in'), gmail('A@x.in')])).toEqual([gmail('a@x.in'), gmail('b@x.in')]);
});

test('names are short unless that would be unclear', () => {
  const all = [gmail('priya@gmail.com'), gmail('priya@college.in'), gmail('shop@gmail.com')];
  expect(all.map((a) => shortName(a.account, all))).toEqual(['priya@gmail.com', 'priya@college.in', 'shop']);
});
