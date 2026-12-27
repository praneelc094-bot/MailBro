import {
  AuthRequest,
  exchangeCodeAsync,
  Prompt,
  refreshAsync,
  TokenResponse,
} from 'expo-auth-session';
import * as SecureStore from 'expo-secure-store';

import { config } from '../config';
import { getJson } from '../lib/http';
import { MICROSOFT_REDIRECT_URI } from './redirect';

/** `common` lets both personal (outlook.com) and work/school Microsoft accounts sign in. */
const discovery = {
  authorizationEndpoint: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
  tokenEndpoint: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
};

const SCOPES = ['openid', 'profile', 'offline_access', 'User.Read', 'Mail.ReadWrite'];

const REFRESH_TOKEN_KEY = 'microsoft.refreshToken';
const EMAIL_KEY = 'microsoft.email';

/** Access tokens live only in memory; only the refresh token is kept on disk. */
let current: TokenResponse | null = null;
let refreshing: Promise<TokenResponse> | null = null;

export function isMicrosoftConfigured(): boolean {
  return config.microsoftClientId.length > 0;
}

function requireClientId(): string {
  if (!isMicrosoftConfigured()) {
    throw new Error('Outlook is not set up yet: EXPO_PUBLIC_MS_CLIENT_ID is missing from .env.local.');
  }
  return config.microsoftClientId;
}

async function save(tokens: TokenResponse, email?: string) {
  current = tokens;
  if (tokens.refreshToken) {
    await SecureStore.setItemAsync(REFRESH_TOKEN_KEY, tokens.refreshToken);
  }
  if (email) {
    await SecureStore.setItemAsync(EMAIL_KEY, email);
  }
}

/**
 * Open Microsoft's sign-in page in the browser (auth code + PKCE, no secret).
 * Returns the signed-in email, or null if the user backed out.
 */
export async function signInMicrosoft(): Promise<string | null> {
  const clientId = requireClientId();
  const request = new AuthRequest({
    clientId,
    redirectUri: MICROSOFT_REDIRECT_URI,
    scopes: SCOPES,
    usePKCE: true,
    prompt: Prompt.SelectAccount,
  });

  const result = await request.promptAsync(discovery);
  if (result.type !== 'success') {
    if (result.type === 'error') {
      throw new Error(result.error?.description ?? result.errorCode ?? 'Microsoft sign-in failed.');
    }
    return null;
  }

  const tokens = await exchangeCodeAsync(
    {
      clientId,
      code: result.params.code,
      redirectUri: MICROSOFT_REDIRECT_URI,
      extraParams: { code_verifier: request.codeVerifier ?? '' },
    },
    discovery,
  );

  const me = await getJson<{ mail: string | null; userPrincipalName: string }>(
    'https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName',
    tokens.accessToken,
  );
  const email = me.mail ?? me.userPrincipalName;
  await save(tokens, email);
  return email;
}

/** The email of a previous Microsoft sign-in, if one is saved. No network. */
export async function restoreMicrosoft(): Promise<string | null> {
  if (!isMicrosoftConfigured()) return null;
  const [refreshToken, email] = await Promise.all([
    SecureStore.getItemAsync(REFRESH_TOKEN_KEY),
    SecureStore.getItemAsync(EMAIL_KEY),
  ]);
  return refreshToken && email ? email : null;
}

async function refresh(): Promise<TokenResponse> {
  const clientId = requireClientId();
  const refreshToken = current?.refreshToken ?? (await SecureStore.getItemAsync(REFRESH_TOKEN_KEY));
  if (!refreshToken) {
    throw new Error('Not signed in to Outlook.');
  }
  try {
    const tokens = await refreshAsync({ clientId, refreshToken, scopes: SCOPES }, discovery);
    // Microsoft normally sends a new refresh token; keep the old one if it doesn't.
    tokens.refreshToken ??= refreshToken;
    await save(tokens);
    return tokens;
  } catch (error) {
    // expo-auth-session's TokenError carries the OAuth error code in params.error.
    const oauthError = (error as { params?: { error?: string } }).params?.error;
    if (oauthError === 'invalid_grant') {
      await signOutMicrosoft();
      throw new Error('Outlook sign-in has expired. Connect Outlook again.');
    }
    throw error;
  }
}

/** A current Graph access token, refreshed when it has under a minute left. */
export async function getMicrosoftAccessToken(): Promise<string> {
  if (current && TokenResponse.isTokenFresh(current, 60)) {
    return current.accessToken;
  }
  // Share one refresh between callers that ask at the same moment.
  refreshing ??= refresh().finally(() => {
    refreshing = null;
  });
  return (await refreshing).accessToken;
}

/** Forget the cached access token after Graph rejects it. */
export function discardMicrosoftAccessToken(): void {
  current = null;
}

export async function signOutMicrosoft(): Promise<void> {
  current = null;
  await Promise.all([
    SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY),
    SecureStore.deleteItemAsync(EMAIL_KEY),
  ]);
}
