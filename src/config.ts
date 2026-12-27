/**
 * App-wide settings read from `.env.local` at bundle time (see `.env.example`).
 * Client IDs identify the app to Microsoft; they are not secrets.
 *
 * Google needs no ID here: Google Play services matches the app by its package
 * name and signing-key SHA-1, which you register in Google Cloud.
 */
export const config = {
  microsoftClientId: process.env.EXPO_PUBLIC_MS_CLIENT_ID?.trim() ?? '',
};
