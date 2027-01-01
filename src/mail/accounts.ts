import type { ProviderId } from './types';

/** A signed-in mail account. There can be several Google ones. */
export type Account = { provider: ProviderId; account: string };

export function accountKey({ provider, account }: Account): string {
  return `${provider}:${account.toLowerCase()}`;
}

export function isSameAccount(a: Account, b: Account): boolean {
  return accountKey(a) === accountKey(b);
}

/** The different accounts among these, in order of first appearance. */
export function accountsOf(items: Account[]): Account[] {
  const found = new Map<string, Account>();
  for (const { provider, account } of items) {
    const key = accountKey({ provider, account });
    if (!found.has(key)) found.set(key, { provider, account });
  }
  return [...found.values()];
}

/** A short name for an account: the part before the @, unless another account has the same. */
export function shortName(account: string, all: Account[]): string {
  const name = (address: string) => address.slice(0, address.lastIndexOf('@')).toLowerCase() || address;
  const alike = new Set(all.map((a) => a.account.toLowerCase()).filter((a) => name(a) === name(account)));
  return alike.size > 1 ? account : account.slice(0, name(account).length);
}
