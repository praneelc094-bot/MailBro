import {
  GoogleSignin,
  isSuccessResponse,
} from '@react-native-google-signin/google-signin';

import { SerialQueue, singleFlight } from '../lib/concurrency';

export const GMAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.modify';

let configured = false;

function ensureConfigured() {
  if (!configured) {
    GoogleSignin.configure({ scopes: [GMAIL_SCOPE] });
    configured = true;
  }
}

/**
 * Show Google's account picker and consent screen.
 * Returns the signed-in email, or null if the user backed out.
 */
export async function signInGoogle(): Promise<string | null> {
  ensureConfigured();
  await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });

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
  return response.data.user.email;
}

/** Restore the previous Google sign-in without any UI. Returns the email or null. */
export async function restoreGoogle(): Promise<string | null> {
  ensureConfigured();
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

// The native module allows only one getTokens() and one clearCachedAccessToken()
// at a time; a second overlapping call cancels the first ("previous promise did
// not settle and was overwritten"). Gmail fetches run in parallel, so funnel them.
const tokenClears = new SerialQueue();

/**
 * A current Gmail access token. Google Play services caches and refreshes it.
 * Overlapping callers share one native request, which waits for any pending
 * clear so it never returns a token that's about to be thrown away.
 */
export const getGoogleAccessToken = singleFlight(async () => {
  ensureConfigured();
  await tokenClears.idle();
  const { accessToken } = await GoogleSignin.getTokens();
  return accessToken;
});

/** Drop a token Gmail rejected, so the next getGoogleAccessToken() fetches a fresh one. */
export function discardGoogleAccessToken(token: string): Promise<void> {
  return tokenClears.run(token, async () => {
    await GoogleSignin.clearCachedAccessToken(token);
  });
}

export async function signOutGoogle(): Promise<void> {
  ensureConfigured();
  await GoogleSignin.signOut();
}
