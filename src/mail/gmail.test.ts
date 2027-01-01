import { createGmailProvider } from './gmail';

const mockDiscard = jest.fn(async (_token: string) => undefined);
jest.mock('../auth/google', () => ({
  getGoogleAccessToken: async (email: string) => `token of ${email}`,
  discardGoogleAccessToken: (token: string) => mockDiscard(token),
}));

test('every call goes to the mailbox of its own account', async () => {
  const calls: string[] = [];
  let stale = true;
  globalThis.fetch = (async (url: string, init: { headers: { Authorization: string } }) => {
    calls.push(`${init.headers.Authorization} ${url.replace(/.*\/users\/me/, '')}`);
    const status = stale ? 401 : 200;
    stale = false;
    return { ok: status === 200, status, text: async () => '{}' };
  }) as unknown as typeof fetch;

  await createGmailProvider('a@x.in').trash(['1']);
  await createGmailProvider('b@x.in').archive(['1']);
  expect(calls).toEqual([
    'Bearer token of a@x.in /messages/1/trash',
    'Bearer token of a@x.in /messages/1/trash', // once more with a fresh token
    'Bearer token of b@x.in /messages/batchModify',
  ]);
  expect(mockDiscard).toHaveBeenCalledWith('token of a@x.in');
});
