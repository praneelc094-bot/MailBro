import { MICROSOFT_REDIRECT_URI } from '../auth/redirect';

/**
 * Microsoft sign-in returns to the app on heymail://auth?code=...
 * The auth session reads that link itself; this stops Expo Router from also
 * treating it as a page to open (which would show "Unmatched route").
 */
export function redirectSystemPath({ path, initial }: { path: string | null; initial: boolean }) {
  if (path?.startsWith(MICROSOFT_REDIRECT_URI)) {
    return initial ? '/' : null;
  }
  return path;
}
