import { loadDeadlines, saveDeadline } from './deadlineStore';

jest.mock('expo-sqlite', () => jest.requireActual('../testing/expoSqlite'));

test('remembers deadlines, and mails that have none', async () => {
  const now = 1_800_000_000_000;
  const mail = (id: string) => ({ provider: 'gmail' as const, account: 'me', id });
  await saveDeadline(mail('a'), { at: now + 1000, hasTime: true }, now);
  await saveDeadline(mail('b'), null, now);
  await saveDeadline(mail('old'), null, now - 31 * 24 * 60 * 60 * 1000);
  expect(await loadDeadlines(now)).toEqual(
    new Map([
      ['gmail:me:a', { at: now + 1000, hasTime: true }],
      ['gmail:me:b', null],
    ]),
  );
});
