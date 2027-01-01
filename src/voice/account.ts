import type { Account } from '../mail/accounts';
import type { SenderCount } from '../mail/grouping';
import { NUMBERS } from './describe';
import { isKnown } from './names';
import { spokenWords } from './senders';

/**
 * The account a command is limited to. 'this' is the one being talked about. 'unknown':
 * an account was mentioned, but not clearly which, so nothing may be changed.
 */
export type Where = Account | 'this' | 'all' | 'unknown';

const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth'];
const COLLEGE = ['college', 'university', 'school', 'student', 'institute', 'campus'];
const PERSONAL = ['personal', 'private', 'home'];
const WORK = ['work', 'office', 'company', 'business'];
const SERVICES = ['gmail', 'google', 'outlook', 'microsoft', 'hotmail', 'yahoo'];
/** Anyone can have an address here, so it's probably a personal one. */
const PUBLIC = /^(?:gmail|googlemail|outlook|hotmail|live|msn|yahoo|icloud)\./;
const EDUCATION = /\.(?:edu|ac)(?:\.[a-z]{2})?$/;
/** Parts of addresses that nobody would use as a name. */
const NOT_NAMES = new Set(['mail', 'email', 'the', 'all', 'com', 'net', 'org', 'edu', 'gov', 'googlemail']);

const DETERMINERS = new Set(['my', 'the', 'this', 'that', 'same', 'only', 'these', 'those', 'your']);
const EVERY = new Set(['all', 'both', 'every', 'each']);
const BEFORE = new Set(['in', 'of', 'from', 'on', 'for', 'at', 'inside', 'within', 'to']);
/** "about my bank account" is what a mail is about, not where it is. */
const TOPIC = new Set(['about', 'regarding', 'with', 'saying', 'says', 'mentioning', 'called']);
const EXCEPT = new Set(
  "except but besides unless without not don't keep leave than apart excluding".split(' '),
);
/** Words that can stand between "except" and an account without naming anything else. */
const NOTHING = new Set('the one ones those that which are is mail mails email emails message messages them everything all my from in'.split(' '));
/** What is left of "what's in my college account", "open my college account". */
const LOOKING = new Set("what what's whats is are there show me open check go to switch any anything see look at".split(' '));

function localPart({ account }: Account): string {
  return account.slice(0, account.lastIndexOf('@')).toLowerCase() || account.toLowerCase();
}

/** The words that can describe this account: "my college account". */
function wordsFor(account: Account): string[] {
  const domain = account.account.slice(account.account.lastIndexOf('@') + 1).toLowerCase();
  const kind = EDUCATION.test(domain) ? COLLEGE : PUBLIC.test(domain) ? PERSONAL : WORK;
  const parts = [...(localPart(account).match(/[a-z]+/g) ?? []), ...domain.split('.').slice(0, -1)];
  return [
    ...parts.filter((w) => w.length > 2 && !NOT_NAMES.has(w)),
    ...kind,
    ...(account.provider === 'gmail' ? ['google'] : ['outlook', 'microsoft']),
  ];
}

/** The one account these words describe, or null if that's none or several. */
function describedBy(words: string[], accounts: Account[]): Account | null {
  let left = accounts;
  for (const word of words) {
    const place = ORDINALS.indexOf(word);
    if (place >= 0) {
      if (words.length > 1) return null; // "the first college account" could be meant in two ways
      return accounts[place] ?? null;
    }
    const fits = left.filter((a) => wordsFor(a).includes(word));
    // Without an address at gmail.com, "gmail" is any account at Google.
    left = fits.length === 0 && word === 'gmail' ? left.filter((a) => a.provider === 'gmail') : fits;
  }
  return left.length === 1 ? left[0] : null;
}

type Found = { where: Where; start: number; end: number };

/** The account mentioned around the word "account" at `at`. Null if it isn't about a mail account. */
function readAround(words: string[], at: number, accounts: Account[]): Found | null {
  const unknown: Found = { where: 'unknown', start: at, end: at + 1 };
  const describing = new Set([...accounts.flatMap(wordsFor), ...COLLEGE, ...PERSONAL, ...WORK, ...SERVICES, ...ORDINALS, 'other']);
  let start = at;
  let end = at + 1;
  let where: Where | null = null;

  // The address itself, perhaps written apart: "asha k account".
  for (let n = Math.min(4, at); n >= 1 && !where; n--) {
    const joined = words.slice(at - n, at).join('');
    const exact = accounts.filter((a) => localPart(a).replace(/[^a-z0-9]/g, '') === joined);
    if (exact.length === 1) {
      where = exact[0];
      start = at - n;
    }
  }
  if (!where) {
    while (start > 0 && describing.has(words[start - 1])) start--;
  }
  const described = words.slice(start, at);
  const determiners: string[] = [];
  while (start > 0 && DETERMINERS.has(words[start - 1])) determiners.push(words[--start]);
  let every = false;
  if (described.length === 0) {
    const of = words[start - 1] === 'of' ? 1 : 0;
    if (EVERY.has(words[start - 1 - of] ?? '') && (of === 0 || words[at] === 'accounts')) {
      start -= 1 + of;
      every = true;
    }
  }
  const joining = words[start - 1];
  if (TOPIC.has(joining ?? '')) return null;
  const placed = BEFORE.has(joining ?? '');
  if (placed) start--;

  if (!where && described.length > 0) where = describedBy(described, accounts);
  if (!where && described.length === 0) {
    const number = words[end] === 'number' ? end + 1 : end;
    const place = NUMBERS.indexOf(words[number] ?? '');
    if (every) where = 'all';
    else if (determiners.some((w) => ['this', 'that', 'same'].includes(w))) where = 'this';
    else if (place >= 0 && (placed || determiners.length > 0)) {
      where = accounts[place] ?? 'unknown';
      end = number + 1;
    } else if (placed && words[at] === 'accounts') where = 'all';
    else if (placed && accounts.length === 1) where = accounts[0];
  }
  if (!where) {
    // "from my bank account" sounds like a place. "bank account mails" doesn't.
    const near = words.slice(Math.max(0, start - 3), start);
    const place = near.findLastIndex((w) => BEFORE.has(w));
    return placed || (described.length > 0 && determiners.length > 0) || place > near.findLastIndex((w) => TOPIC.has(w))
      ? unknown
      : null;
  }
  // "my college and personal accounts": only one of them was read.
  if (['and', 'or'].includes(joining ?? '')) return unknown;
  // "all except my college account" means everywhere else.
  const before = words.slice(0, start);
  const except = before.findLastIndex((w) => EXCEPT.has(w));
  if (except >= 0 && before.slice(except + 1).every((w) => NOTHING.has(w))) return unknown;
  return { where, start, end };
}

/**
 * Take the account out of a command: "delete promotions in my college account" is
 * "delete promotions", there. `where` is null if no mail account was mentioned.
 */
export function takeAccount(text: string, accounts: Account[], senders: SenderCount[]): { where: Where | null; rest: string } {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const nothing = { where: null, rest: text };
  if (accounts.length === 0) return nothing;
  // A sender can be called "Google Accounts".
  const names = senders.map((s) => spokenWords(s.name)).filter((n) => n.some((w) => /^accounts?$/.test(w)));
  if (names.some((name) => ` ${words.join(' ')} `.includes(` ${name.join(' ')} `))) return nothing;

  let where: Where | null = null;
  let left = words;
  for (let at = 0; at < left.length; at++) {
    if (!/^accounts?$/.test(left[at])) continue;
    const found = readAround(left, at, accounts);
    if (!found) continue;
    // One account at a time.
    if (found.where === 'unknown' || where) return { where: 'unknown', rest: text };
    where = found.where;
    left = [...left.slice(0, found.start), ...left.slice(found.end)];
    at = found.start - 1;
  }
  return where ? { where, rest: left.join(' ') } : nothing;
}

/** True if nothing is left but the wish to look at the account. */
export function isLooking(rest: string): boolean {
  return rest.split(' ').every((w) => w === '' || LOOKING.has(w));
}

/** What to listen for to hear which account is meant. */
export function accountPhrases(accounts: Account[]): string[] {
  if (accounts.length < 2) return [];
  const words = new Set([...accounts.flatMap(wordsFor).filter(isKnown), ...ORDINALS.slice(0, accounts.length)]);
  return [
    'only this mail',
    'of this account',
    'in this account',
    'in all accounts',
    ...[...words].map((w) => `in ${ORDINALS.includes(w) ? 'the' : 'my'} ${w} account`),
  ];
}
