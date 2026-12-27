/**
 * Where Microsoft sends the browser back after sign-in. Uses the app's `scheme`
 * from app.json and must match the redirect URI in the Microsoft app registration
 * exactly.
 */
export const MICROSOFT_REDIRECT_URI = 'heymail://auth';
