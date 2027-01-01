const mockSaved = new Map<string, string>();
jest.mock('expo-sqlite/kv-store', () => ({
  __esModule: true,
  default: {
    getItemSync: (key: string) => mockSaved.get(key) ?? null,
    setItemSync: (key: string, value: string) => void mockSaved.set(key, value),
  },
}));

const mockTokens = {
  getToken: jest.fn(async (email: string) => `token of ${email}`),
  clearToken: jest.fn(async () => undefined),
};
let mockHasModule = true;
jest.mock('expo', () => ({ requireOptionalNativeModule: () => (mockHasModule ? mockTokens : null) }));

const SCOPE = 'https://www.googleapis.com/auth/gmail.modify';
/** The sign-in library: it only knows the last account. */
let mockLast: string | null;
/** Who the user picks in Google's list; null for backing out. */
let mockPick: string | null;
const mockGoogle = {
  configure: jest.fn(),
  hasPlayServices: async () => true,
  hasPreviousSignIn: () => mockLast !== null,
  signIn: jest.fn(async () => {
    mockLast = mockLast ?? mockPick;
    return mockLast ? { type: 'success', data: { scopes: [SCOPE], user: { email: mockLast } } } : { type: 'cancelled', data: null };
  }),
  signInSilently: async () => ({ type: 'success', data: { user: { email: mockLast } } }),
  getCurrentUser: () => (mockLast ? { user: { email: mockLast } } : null),
  signOut: jest.fn(async () => void (mockLast = null)),
  getTokens: jest.fn(async () => ({ accessToken: 'token of the last one' })),
  clearCachedAccessToken: jest.fn(async () => undefined),
};
jest.mock('@react-native-google-signin/google-signin', () => ({
  GoogleSignin: mockGoogle,
  isSuccessResponse: (response: { type: string }) => response.type === 'success',
}));

/** The app as freshly started, in a build with or without our own module. */
function start(hasModule = true) {
  mockHasModule = hasModule;
  jest.resetModules();
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('./google') as typeof import('./google');
}

beforeEach(() => {
  mockSaved.clear();
  mockLast = null;
  mockPick = null;
  jest.clearAllMocks();
});

test('takes over the account connected before, then adds others next to it', async () => {
  mockLast = 'me@gmail.com';
  let google = start();
  expect(await google.restoreGoogle()).toEqual(['me@gmail.com']);
  mockPick = 'college@x.ac.in';
  expect(await google.signInGoogle()).toBe('college@x.ac.in');
  google = start();
  expect(await google.restoreGoogle()).toEqual(['me@gmail.com', 'college@x.ac.in']);
});

test('backing out, or adding the same account again, changes nothing', async () => {
  mockPick = 'me@gmail.com';
  const google = start();
  await google.signInGoogle();
  mockPick = null;
  expect(await google.signInGoogle()).toBeNull();
  mockPick = 'Me@gmail.com';
  await google.signInGoogle();
  expect(await google.restoreGoogle()).toEqual(['me@gmail.com']);
});

test('each account uses its own token', async () => {
  const google = start();
  const [a, again, b] = await Promise.all([
    google.getGoogleAccessToken('a@x.in'),
    google.getGoogleAccessToken('a@x.in'),
    google.getGoogleAccessToken('b@x.in'),
  ]);
  expect([a, again, b]).toEqual(['token of a@x.in', 'token of a@x.in', 'token of b@x.in']);
  expect(mockTokens.getToken).toHaveBeenCalledTimes(2);
  await google.discardGoogleAccessToken(a);
  expect(mockTokens.clearToken).toHaveBeenCalledWith('token of a@x.in');
});

test('disconnecting one account leaves the others', async () => {
  const google = start();
  mockPick = 'a@x.in';
  await google.signInGoogle();
  mockPick = 'b@x.in';
  await google.signInGoogle();
  mockGoogle.signOut.mockClear();
  await google.signOutGoogle('a@x.in');
  expect(mockGoogle.signOut).not.toHaveBeenCalled();
  expect(await google.restoreGoogle()).toEqual(['b@x.in']);
  await google.signOutGoogle('b@x.in');
  expect(mockLast).toBeNull();
  expect(await google.restoreGoogle()).toEqual([]);
});

test('signing in again goes straight to that account', async () => {
  const google = start();
  mockPick = 'a@x.in';
  await google.signInGoogle('a@x.in');
  expect(mockGoogle.configure).toHaveBeenLastCalledWith({ scopes: [SCOPE], accountName: 'a@x.in' });
});

test('an older build still works with its one account', async () => {
  mockLast = 'me@gmail.com';
  const google = start(false);
  expect(google.severalGoogleAccounts).toBe(false);
  expect(await google.restoreGoogle()).toEqual(['me@gmail.com']);
  expect(await google.getGoogleAccessToken('me@gmail.com')).toBe('token of the last one');
  await google.signOutGoogle('me@gmail.com');
  expect(await google.restoreGoogle()).toEqual([]);
  expect(mockSaved.size).toBe(0);
});
