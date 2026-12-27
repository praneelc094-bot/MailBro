/** Pull the human-readable message out of a Google or Microsoft Graph error body. */
function apiMessage(body: string): string | undefined {
  try {
    // Both APIs reply with { "error": { "message": "..." } }.
    const message = (JSON.parse(body) as { error?: { message?: unknown } }).error?.message;
    return typeof message === 'string' ? message : undefined;
  } catch {
    return undefined;
  }
}

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly body: string,
    url: string,
  ) {
    // React Native's URL polyfill doesn't implement `.host`, so pull it out by hand.
    const host = url.match(/^https?:\/\/([^/?#]+)/)?.[1] ?? url;
    super(`${host} replied ${status}: ${apiMessage(body) ?? body.slice(0, 200)}`);
    this.name = 'HttpError';
  }
}

export type RequestOptions = {
  method?: 'GET' | 'POST' | 'PATCH';
  /** Sent as JSON. */
  body?: unknown;
  headers?: Record<string, string>;
};

/**
 * Call a JSON API with a bearer token. Returns the parsed reply, or undefined for
 * an empty one (e.g. 204). Throws HttpError on a non-2xx reply; a network failure
 * (offline, DNS, timeout) rejects with fetch's own TypeError.
 */
export async function requestJson<T>(
  url: string,
  accessToken: string,
  { method = 'GET', body, headers }: RequestOptions = {},
): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
      ...(body !== undefined && { 'Content-Type': 'application/json' }),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    throw new HttpError(res.status, await res.text(), url);
  }
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

/** GET a JSON resource with a bearer token. */
export function getJson<T>(url: string, accessToken: string, headers?: Record<string, string>): Promise<T> {
  return requestJson<T>(url, accessToken, { headers });
}

/**
 * Turn a record into a query string. Values are encoded; keys are used as written
 * (Graph's `$filter`, `$top`, ... keys must keep their literal `$`).
 */
export function query(params: Record<string, string | number>): string {
  return Object.entries(params)
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`)
    .join('&');
}

/** A mail that no longer exists on the server. Actions on it have nothing left to do. */
export function isGone(error: unknown): boolean {
  return error instanceof HttpError && error.status === 404;
}

/** Failures worth retrying later: no network, timeouts, rate limits, server trouble. */
export function isRetryable(error: unknown): boolean {
  if (!(error instanceof HttpError)) return true;
  return error.status === 408 || error.status === 429 || error.status >= 500;
}
