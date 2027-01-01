import {
  GoogleSignin,
  isSuccessResponse,
} from '@react-native-google-signin/google-signin';
import { NativeModule, requireOptionalNativeModule } from 'expo';
import Storage from 'expo-sqlite/kv-store';

import { SerialQueue, singleFlight } from '../lib/concurrency';

export const GMAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.modify';

/** Our own native module, in modules/google-accounts. */
declare class GoogleAccountsModule extends NativeModule {
  getToken(email: string, scope: string): Promise<string>;
  clearToken(token: string): Promise<void>;
}

/**
 * The sign-in library below only knows the account that signed in last. This gives access to
 * every account that has allowed the app. Older builds don't have it, and hold one account.
 */
const tokens = requireOptionalNativeModule<GoogleAccountsModule>('HeyMailGoogleAccounts');

/** True if this build can hold more than one Google account. */
export const severalGoogleAccounts = tokens !== null;

/** The emails of the connected accounts, in the order they were added. */
const ACCOUNTS_KEY = 'google.accounts';

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

function savedAccounts(): string[] | null {
  const saved = Storage.getItemSync(ACCOUNTS_KEY);
  return saved === null ? null : (JSON.parse(saved) as string[]);
}

function saveAccounts(emails: string[]) {
  Storage.setItemSync(ACCOUNTS_KEY, JSON.stringify(emails));
}

/** `email` makes the sign-in go to that account, instead of letting the user pick one. */
function configure(email?: string) {
  GoogleSignin.configure({ scopes: [GMAIL_SCOPE], ...(email && { accountName: email }) });
}

/**
 * Show Google's account picker and consent screen, or sign in again to `email`.
 * Returns the signed-in email, or null if the user backed out.
 */
export async function signInGoogle(email?: string): Promise<string | null> {
  configure(email);
  await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  // Without this it would return the last account again, and not show the picker. Accounts
  // that are already connected don't depend on it.
  if (severalGoogleAccounts) await GoogleSignin.signOut().catch(() => undefined);

  const response = await GoogleSignin.signIn();
  if (!isSuccessResponse(response)) return null;

  if (!response.data.scopes.includes(GMAIL_SCOPE)) {
    // Google lets people untick individual permissions. Ask once more for Gmail.
    const retry = await GoogleSignin.addScopes({ scopes: [GMAIL_SCOPE] });
    if (!retry || !isSuccessResponse(retry) || !retry.data.scopes.includes(GMAIL_SCOPE)) {
      await GoogleSignin.signOut();
      throw new Error('Hey Mail needs permission to read and organise your Gmail to work.');
    }
  }
  const signedIn = response.data.user.email;
  if (severalGoogleAccounts) {
    const others = savedAccounts() ?? [];
    if (!others.some((e) => same(e, signedIn))) saveAccounts([...others, signedIn]);
  }
  return signedIn;
}

/** The account the sign-in library remembers, without any UI. */
async function restoreLastAccount(): Promise<string | null> {
  configure();
  if (!GoogleSignin.hasPreviousSignIn()) return null;
  try {
    const response = await GoogleSignin.signInSilently();
    return response.type === 'success' ? response.data.user.email : null;
  } catch {
    // Offline: silent sign-in needs Google's servers, but the account saved on the
    // phone is still known, so cached mail can be shown and actions queued for it.
    return GoogleSignin.getCurrentUser()?.user.email ?? null;
  }
}

/** The emails of the Google accounts connected earlier. */
export async function restoreGoogle(): Promise<string[]> {
  const saved = severalGoogleAccounts ? savedAccounts() : null;
  if (saved) return saved;
  const last = await restoreLastAccount();
  const emails = last ? [last] : [];
  // The first start with this build: take over the account connected before.
  if (severalGoogleAccounts && last) saveAccounts(emails);
  return emails;
}

// Gmail fetches run in parallel, and the sign-in library allows only one getTokens() and one
// clearCachedAccessToken() at a time ("previous promise did not settle and was overwritten"),
// so funnel them.
const tokenClears = new SerialQueue();
const requests = new Map<string, () => Promise<string>>();

/**
 * A current Gmail access token for this account. Google Play services caches and refreshes it.
 * Overlapping callers share one native request, which waits for any pending clear so it never
 * returns a token that's about to be thrown away.
 */
export function getGoogleAccessToken(email: string): Promise<string> {
  const key = email.toLowerCase();
  let request = requests.get(key);
  if (!request) {
    request = singleFlight(async () => {
      await tokenClears.idle();
      if (tokens) return tokens.getToken(email, GMAIL_SCOPE);
      configure();
      return (await GoogleSignin.getTokens()).accessToken;
    });
    requests.set(key, request);
  }
  return request();
}

/** Drop a token Gmail rejected, so the next getGoogleAccessToken() fetches a fresh one. */
export function discardGoogleAccessToken(token: string): Promise<void> {
  return tokenClears.run(token, async () => {
    if (tokens) await tokens.clearToken(token);
    else await GoogleSignin.clearCachedAccessToken(token);
  });
}

export async function signOutGoogle(email: string): Promise<void> {
  if (severalGoogleAccounts) saveAccounts((savedAccounts() ?? []).filter((e) => !same(e, email)));
  configure();
  const last = GoogleSignin.getCurrentUser()?.user.email;
  if (!severalGoogleAccounts || (last && same(last, email))) await GoogleSignin.signOut();
}
