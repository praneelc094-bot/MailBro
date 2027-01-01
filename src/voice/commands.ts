import { CATEGORY_ORDER } from '../mail/grouping';
import type { MailCategory } from '../mail/types';
import { NUMBERS } from './describe';
import type { Period } from './when';

/** What voice can do to mail. "Delete" always means move to Trash. */
export type VoiceAction = 'trash' | 'archive' | 'markRead';

/** Narrows mails down by what they're about and when they came. */
export type Filter = { about: string[]; period: Period | null };

/** Which mails an action is about, as far as the words alone tell. */
export type Target = {
  category: MailCategory | null;
  /** "the second one" is 2. */
  number: number | null;
  /** Words that may name a sender, e.g. "amazon". Can hold "[unk]": something was said but not recognised. */
  sender: string | null;
  /** "all", "these", "them": clearly more than one mail. */
  plural: boolean;
  /** "this mail", "only this": exactly one mail, never a whole group. */
  single?: boolean;
  filter?: Filter;
};

export type Command =
  | { kind: 'overview' }
  /** Go through the groups one by one. */
  | { kind: 'sort' }
  /** Read a group's mails aloud; without a category, the current or first group. */
  | { kind: 'read'; category: MailCategory | null }
  | { kind: 'readOne'; number: number }
  /** "what's in the mail from amazon". Like Target's sender, this can hold "[unk]". */
  | { kind: 'readFrom'; sender: string }
  /** Read the mails that fit. Only the language model gives this one. */
  | { kind: 'find'; category: MailCategory | null; sender: string | null; filter: Filter | null }
  /** Always put this sender's mails in that group. */
  | { kind: 'rule'; sender: string; category: MailCategory }
  /** `except` is what was said after "except": empty if nothing recognisable was. */
  | { kind: 'act'; action: VoiceAction; target: Target; except: string | null }
  | { kind: 'keep' }
  | { kind: 'undo' }
  | { kind: 'next' }
  | { kind: 'deadlines' }
  | { kind: 'help' }
  | { kind: 'refresh' }
  /** Stop listening for "Hey Mail". */
  | { kind: 'wakeOff' }
  /** Something the app can't do. */
  | { kind: 'unable' }
  /** A change that wasn't understood completely, so it isn't made. */
  | { kind: 'unclear' }
  | { kind: 'stop' }
  | { kind: 'yes' }
  | { kind: 'no' }
  | { kind: 'unknown' };

const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];

const VERBS = ['delete', 'archive'];

/**
 * What the recogniser listens for. Choosing between known phrases is far more
 * accurate than free dictation with a small model. "[unk]" catches everything else.
 * It can also join parts of phrases, so not every combination has to be listed.
 */
const COMMAND_PHRASES: string[] = [
  "what's new",
  'what is new',
  'any new mail',
  'any new mails',
  'how many mails',
  'how many unread mails',
  'check my mail',
  'check my mails',
  'sort my mail',
  'sort my mails',
  'start sorting',
  'read my mail',
  'read my mails',
  'read them',
  'read it',
  "what's in the mail from",
  'what is in the mail from',
  "what's in",
  'read the mail from',
  'read the mails from',
  'open the mail from',
  'any mail from',
  'tell me about',
  'tell me about the mail from',
  'what does',
  'what did',
  ...CATEGORY_ORDER.flatMap((c) => [c, `read ${c}`, `mark ${c} as read`]),
  ...VERBS.flatMap((verb) => [
    verb,
    `${verb} it`,
    `${verb} this one`,
    `${verb} them`,
    `${verb} these`,
    `${verb} all`,
    `${verb} everything`,
    `${verb} all except`,
    `${verb} the first one`,
    ...CATEGORY_ORDER.map((c) => `${verb} ${c}`),
  ]),
  'mark as read',
  'mark it as read',
  'mark them as read',
  'mark all as read',
  'mark all as read except',
  'mark the first one as read',
  ...ORDINALS.flatMap((o) => [`read the ${o} one`, `except the ${o} one`]),
  ...NUMBERS.flatMap((n) => [`number ${n}`, `except number ${n}`, `and number ${n}`]),
  'keep',
  'keep them',
  'keep all',
  'skip',
  'undo',
  'undo that',
  'next',
  'more',
  'read more',
  'continue',
  'deadlines',
  'any deadlines',
  'what is due',
  "what's due",
  'refresh',
  'check for new mail',
  'turn off hey mail',
  'help',
  'what can i say',
  'stop',
  'cancel',
];

/** For a question that changes mail: nothing but the answers, so little can be mistaken for "yes". */
export const YES_NO_PHRASES: string[] = ['yes', 'no', "no don't", 'cancel', 'stop', '[unk]'];

/** All commands, plus the given sender names in the places they can be said. */
export function commandPhrases(senderNames: string[]): string[] {
  return [
    ...COMMAND_PHRASES,
    ...senderNames.flatMap((name) => [
      `except ${name}`,
      `and ${name}`,
      `from ${name}`,
      `delete ${name}`,
      `read ${name}`,
      `about ${name}`,
      `in ${name} mail`,
      `does ${name} say`,
      `did ${name} send`,
    ]),
    '[unk]',
  ];
}

export const UNKNOWN = '[unk]';

function wordsOf(heard: string): string[] {
  return (
    heard
      .toLowerCase()
      .replace(/’/g, "'")
      .match(/\[unk\]|[a-z']+/g) ?? []
  );
}

/** Take spoken numbers out of `words`: "the second one", "number two". */
export function takeNumbers(words: string[]): { numbers: number[]; rest: string[] } {
  const numbers: number[] = [];
  const rest: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const ordinal = ORDINALS.indexOf(words[i]);
    const cardinal = words[i] === 'number' ? NUMBERS.indexOf(words[i + 1] ?? '') : -1;
    if (ordinal >= 0) {
      numbers.push(ordinal + 1);
      if (words[i + 1] === 'one') i++;
    } else if (cardinal >= 0) {
      numbers.push(cardinal + 1);
      i++;
    } else {
      rest.push(words[i]);
    }
  }
  return { numbers, rest };
}

function takeCategory(words: string[]): { category: MailCategory | null; rest: string[] } {
  const isCategory = (word: string) => CATEGORY_ORDER.find((c) => c.replace(/s$/, '') === word.replace(/s$/, ''));
  const hit = words.find(isCategory);
  return { category: hit ? isCategory(hit)! : null, rest: words.filter((w) => w !== hit) };
}

const PLURAL = new Set(['all', 'everything', 'them', 'these', 'those', 'mails', 'emails', 'messages']);
/** Words after "delete" that don't narrow down what to delete. */
const FILLER = new Set(
  'it this that the of a one ones mail email message group please as read from my in only'.split(' '),
);

/** True if the words point at one mail: "this mail", "only this one". */
export function pointsAtOne(words: string[]): boolean {
  if (words.some((w) => PLURAL.has(w))) return false;
  const at = words.findIndex((w) => w === 'this' || w === 'that');
  if (at < 0) return words.includes('only') && words.includes('it');
  return words.includes('only') || words.slice(at + 1).some((w) => ['mail', 'email', 'message'].includes(w));
}

function parseAct(action: VoiceAction, words: string[]): Command {
  const cut = words.findIndex((w) => w === 'except' || w === 'but');
  const head = cut < 0 ? words : words.slice(0, cut);
  const { numbers, rest } = takeNumbers(head);
  const { category, rest: others } = takeCategory(rest);
  const sender = others.filter((w) => !PLURAL.has(w) && !FILLER.has(w)).join(' ');
  return {
    kind: 'act',
    action,
    target: {
      category,
      number: numbers.length === 1 ? numbers[0] : null,
      // Several numbers at once aren't supported: treat them as not understood, never as "all".
      sender: numbers.length > 1 ? UNKNOWN : sender || null,
      plural: others.some((w) => PLURAL.has(w)),
      ...(pointsAtOne(others) ? { single: true } : {}),
    },
    except: cut < 0 ? null : words.slice(cut + 1).join(' '),
  };
}

/** Words that a sender's name comes after, in a question about their mail... */
const BEFORE_NAME = new Set('from about in does did'.split(' '));
/** ...and words that can have one after them, but also mean something without. */
const MAYBE_BEFORE_NAME = new Set(['read', 'open']);
/** Words in such a question that don't name anyone. */
const AROUND = new Set(
  "a all an and any about check did does everything from in is it message messages mail mails email emails my new of open please read say says send sent tell me that the this what what's".split(
    ' ',
  ),
);

/** What may name the sender that is asked about, or null if the question is about something else. */
function askedAbout(words: string[]): string | null {
  const names = (some: string[]) => some.some((w) => !AROUND.has(w));
  const after = (before: Set<string>) => words.slice(words.findLastIndex((w) => before.has(w)) + 1);
  if (words.some((w) => BEFORE_NAME.has(w))) {
    const said = after(BEFORE_NAME);
    return names(said) ? said.join(' ') : UNKNOWN; // the name itself was missed
  }
  if (words.some((w) => MAYBE_BEFORE_NAME.has(w))) {
    const said = after(MAYBE_BEFORE_NAME);
    return names(said) ? said.join(' ') : null;
  }
  // "amazon mail". Here nothing announces a name, so noise isn't taken for one.
  const aboutMail = words.some((w) => /^(?:e?mails?|messages?)$/.test(w));
  return aboutMail && names(words) && !words.includes(UNKNOWN) && !words.includes('many') ? words.join(' ') : null;
}

/** Work out what was asked with plain keyword matching. The order matters: "stop" always wins. */
export function parseCommand(heard: string): Command {
  const words = wordsOf(heard);
  const has = (...any: string[]) => any.some((w) => words.includes(w));

  if (has('stop', 'cancel', 'quiet')) return { kind: 'stop' };
  if (has('undo')) return { kind: 'undo' };
  if (has("don't", 'no')) return { kind: 'no' };
  const verb = words.findIndex((w) => ['delete', 'trash', 'remove', 'archive', 'mark'].includes(w));
  if (verb >= 0) {
    // "do not delete all", "except amazon delete all": the part before changes what is meant.
    if (words.slice(0, verb).some((w) => ['not', 'never', 'except', 'but'].includes(w))) return { kind: 'unknown' };
    const action = words[verb] === 'archive' ? 'archive' : words[verb] === 'mark' ? 'markRead' : 'trash';
    return parseAct(action, words.slice(verb + 1));
  }
  if (has('help') || /\bwhat can (?:i|you)\b/.test(words.join(' '))) return { kind: 'help' };
  if (has('refresh') || /\bcheck for\b/.test(words.join(' '))) return { kind: 'refresh' };
  if (/\bturn off\b/.test(words.join(' '))) return { kind: 'wakeOff' };
  if (has('sort', 'sorting')) return { kind: 'sort' };
  if (has('keep', 'skip')) return { kind: 'keep' };
  if (has('deadline', 'deadlines', 'due')) return { kind: 'deadlines' };
  const [number] = takeNumbers(words).numbers;
  if (number) return { kind: 'readOne', number };
  const { category, rest } = takeCategory(words);
  // "read updates from amazon" is about Amazon.
  const from = words.lastIndexOf('from');
  const named = from >= 0 && rest.slice(rest.lastIndexOf('from') + 1).some((w) => !AROUND.has(w) && w !== UNKNOWN);
  if (category && !named) return { kind: 'read', category };
  if (has('next', 'more', 'continue')) return { kind: 'next' };
  const sender = has('them', 'these', 'those') ? null : askedAbout(words);
  if (sender) return { kind: 'readFrom', sender };
  if (has('read')) return { kind: 'read', category: null };
  if (has('new', 'many', 'check', 'unread', 'mail', 'mails')) return { kind: 'overview' };
  if (has('yes')) return { kind: 'yes' };
  return { kind: 'unknown' };
}

const NO = new Set("no nope nah not don't never cancel".split(' '));
const AROUND_YES = new Set('yes please do it'.split(' '));

/**
 * The answer to "yes or no?". Strict on purpose: only a plain "yes" counts, and
 * anything unclear around it makes it unclear. A "no" anywhere is a no.
 */
export function parseYesNo(heard: string): 'yes' | 'no' | 'stop' | null {
  const words = wordsOf(heard);
  if (words.includes('stop')) return 'stop';
  if (words.some((w) => NO.has(w))) return 'no';
  return words.includes('yes') && words.every((w) => AROUND_YES.has(w)) ? 'yes' : null;
}
