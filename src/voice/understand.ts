import type { Request } from '../ai/commandPrompt';
import type { Account } from '../mail/accounts';
import type { SenderCount } from '../mail/grouping';
import { mailKey, type MailSummary } from '../mail/types';
import { isLooking, takeAccount, type Where } from './account';
import { commandPhrases, parseCommand, pointsAtOne, UNKNOWN, type Command, type Filter, type VoiceAction } from './commands';
import { NUMBERS, type MailNotes } from './describe';
import { matchSenders, restoreNames, spokenWords } from './senders';
import { mentionsTime, parsePeriod } from './when';

/**
 * What may have been said, the most likely first. `free`: it can be any words, not just the
 * expected phrases.
 */
export type Heard = { said: string[]; free: boolean };

const wordsOf = (text: string) => text.toLowerCase().match(/[a-z']+/g) ?? [];

/** Politeness around a command, which means nothing by itself. */
const POLITE =
  /\b(?:(?:can|could|would|will) you|i(?: want|'d like| would like) (?:you )?to|hey mail|please|kindly|just|now|okay|ok|um|uh|hey)\b/g;

/** The words of the commands. All others need the model. */
const COMMAND_WORDS = new Set([...commandPhrases([]).flatMap((phrase) => phrase.split(' ')), 'but', 'email', 'emails']);

const ORDINAL_DIGITS = '1st 2nd 3rd 4th 5th 6th 7th 8th 9th 10th'.split(' ');
const ORDINALS = 'first second third fourth fifth sixth seventh eighth ninth tenth'.split(' ');

/** Free speech written the way the rules expect it: "Read the 2nd e-mail." is "read the second email". */
export function plainWords(text: string): string {
  return text
    .toLowerCase()
    .replace(/’/g, "'")
    .replace(/\be-mail/g, 'email')
    .replace(/[^a-z0-9'\s]/g, ' ')
    .split(/\s+/)
    .map((w) => ORDINALS[ORDINAL_DIGITS.indexOf(w)] ?? (/^\d+$/.test(w) ? (NUMBERS[Number(w) - 1] ?? w) : w))
    .join(' ')
    .trim();
}

/** True if the fixed rules understand all of `text`, not just some words in it. */
function isPlain(text: string, senders: SenderCount[]): boolean {
  if (parseCommand(text).kind === 'unknown') {
    const match = matchSenders(text, senders);
    return match.sure && match.senders.length > 0;
  }
  const names = new Set(senders.flatMap((s) => spokenWords(s.name)));
  const words: string[] = wordsOf(text);
  // "delete only this mail", but not "keep only amazon", which is about all the others.
  const only = parseCommand(text).kind === 'act' && !words.includes('keep');
  return words.every((w) => COMMAND_WORDS.has(w) || names.has(w) || (only && w === 'only'));
}

/** What to ask the language model about. The account is already taken out of `said`. */
export type Ask = { said: string; perhaps: string; where?: Where };

/**
 * Rules first: `say` is text for the fixed rules. If they don't understand all of it, `ask` is
 * what to ask the language model about, with another way it may have been heard.
 */
export function decide(heard: Heard, senders: SenderCount[], accounts: Account[] = []): { say: string; ask: Ask | null } {
  if (!heard.free) return { say: heard.said[0] ?? '', ask: null };
  const [full = '', ...others] = heard.said.map((text) => restoreNames(plainWords(text), senders));
  const strip = (text: string) => text.replace(POLITE, ' ').replace(/\s+/g, ' ').trim();
  const take = (text: string) => takeAccount(text, accounts, senders);
  const understood = (text: string) => {
    const { where, rest } = take(text);
    return isPlain(rest, senders) || (where !== null && where !== 'unknown' && isLooking(rest));
  };
  const say = strip(full);
  if (understood(say)) return { say, ask: null };
  const { where, rest } = take(say);
  const isChange = parseCommand(rest).kind === 'act';
  // Which account has to be cleared up first, and that needs no model.
  if (where === 'unknown' && isChange) return { say, ask: null };
  // A less likely version may do for a question, but not for a change.
  const other = others.map(strip).find((text) => understood(text) && parseCommand(take(text).rest).kind !== 'act');
  if (other) return { say: other, ask: null };
  // One stray word is more likely noise than a request.
  const enough = wordsOf(say).length >= 2;
  // Without the model's answer, a half-understood change isn't even suggested.
  const fallback = say && !isChange ? say : UNKNOWN;
  if (!enough) return { say: fallback, ask: null };
  const perhaps = others.find((text) => text !== full);
  return {
    say: fallback,
    ask: { said: take(full).rest, perhaps: perhaps ? take(perhaps).rest : '', ...(where ? { where } : {}) },
  };
}

const ACTIONS: Partial<Record<Request['do'], VoiceAction>> = { delete: 'trash', archive: 'archive', mark_read: 'markRead' };
const EXCEPTION = /\b(?:except|but|besides|unless|without|not|don't|keep|leave)\b/;
/** Words that say which mails are meant without describing them. */
const POINTING = /\b(?:all|everything|every|them|these|those|this|that|it|one)\b/;
const SEVERAL = /\b(?:all|everything|every|them|these|those|mails|emails|messages)\b/;
const VAGUE = new Set(
  'the and any all for from about with mail mails email emails message messages that this what when where who how anything something everything stuff things delete archive read find show tell older than old new'.split(' '),
);

/**
 * Turn the model's answer into a command, checked against what was really said. The model
 * is small and can overlook half a sentence. For reading that is harmless, but a change
 * must never cover more mail than was asked for, so then it's 'unclear' instead.
 */
export function toCommand(request: Request, said: string, now: number): Command {
  const text = said.toLowerCase();
  const spokenSet = new Set(wordsOf(text));
  const nameOf = (name: string | null) => (name && spokenWords(name).join(' ')) || null;
  const sender = nameOf(request.sender);
  const keep = nameOf(request.keep);
  const names = new Set([sender, keep].flatMap((n) => n?.split(' ') ?? []));
  const about = wordsOf(request.about).filter(
    (w) => w.length > 2 && !VAGUE.has(w) && !names.has(w) && w !== request.group && !mentionsTime(w),
  );
  const topic = about.filter((w) => spokenSet.has(w));
  const period = parsePeriod(text, now);
  const filter: Filter | null = topic.length > 0 || period ? { about: topic, period } : null;

  const action = ACTIONS[request.do];
  if (action) {
    const exception = EXCEPTION.exec(text);
    const missed =
      (exception && (!keep || mentionsTime(text.slice(exception.index)))) ||
      (keep && !exception) ||
      (mentionsTime(text) && !period) ||
      topic.length < about.length ||
      // An account that was mentioned but not recognised.
      (/\baccounts?\b/.test(text) && !topic.some((w) => /^accounts?$/.test(w))) ||
      (!sender && !request.group && !filter && !POINTING.test(text));
    if (missed) return { kind: 'unclear' };
    return {
      kind: 'act',
      action,
      target: {
        category: request.group,
        number: null,
        sender,
        // "get rid of it" is one mail, if one is being talked about.
        plural: Boolean(request.group || sender || filter || keep) || SEVERAL.test(text),
        ...(pointsAtOne(wordsOf(text)) ? { single: true } : {}),
        ...(filter ? { filter } : {}),
      },
      except: keep,
    };
  }

  switch (request.do) {
    case 'read':
      if (sender || filter) return { kind: 'find', category: request.group, sender, filter };
      return { kind: 'read', category: request.group };
    case 'count':
      return { kind: 'overview' };
    case 'move_sender':
      return sender && request.group ? { kind: 'rule', sender, category: request.group } : { kind: 'unclear' };
    case 'turn_off':
      return { kind: 'wakeOff' };
    case 'other':
      return { kind: 'unable' };
    case 'sort':
    case 'undo':
    case 'deadlines':
    case 'refresh':
    case 'help':
      return { kind: request.do };
    default:
      return { kind: 'unclear' };
  }
}

/** Mails that fit. For a change every topic word has to be in the mail; for reading, some will do. */
export function applyFilter(mails: MailSummary[], filter: Filter | null, notes: MailNotes, strict: boolean): MailSummary[] {
  if (!filter) return mails;
  const { about, period } = filter;
  const inTime = mails.filter(
    (m) => (!period?.after || m.receivedAt >= period.after) && (!period?.before || m.receivedAt < period.before),
  );
  if (about.length === 0) return inTime;
  const stems = about.map((w) => (w.length > 3 ? w.replace(/s$/, '') : w));
  const has = (mail: MailSummary) => {
    const words = wordsOf(`${mail.fromName} ${mail.subject} ${mail.snippet} ${notes.summaries.get(mailKey(mail)) ?? ''}`);
    return (stem: string) => words.some((w) => w.startsWith(stem));
  };
  const all = inTime.filter((m) => stems.every(has(m)));
  return all.length > 0 || strict ? all : inTime.filter((m) => stems.some(has(m)));
}

/** "about exam fee, older than 7 days" */
export function describeFilter(filter: Filter | null): string {
  if (!filter) return '';
  return [filter.about.length > 0 ? `about ${filter.about.join(' ')}` : '', filter.period?.label ?? ''].filter(Boolean).join(', ');
}
