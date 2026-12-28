import { CATEGORY_ORDER } from '../mail/grouping';
import type { MailCategory } from '../mail/types';
import { NUMBERS } from './describe';

/** What voice can do to mail. "Delete" always means move to Trash. */
export type VoiceAction = 'trash' | 'archive' | 'markRead';

/** Which mails an action is about, as far as the words alone tell. */
export type Target = {
  category: MailCategory | null;
  /** "the second one" is 2. */
  number: number | null;
  /** Words that may name a sender, e.g. "amazon". Can hold "[unk]": something was said but not recognised. */
  sender: string | null;
  /** "all", "these", "them": clearly more than one mail. */
  plural: boolean;
};

export type Command =
  | { kind: 'overview' }
  /** Go through the groups one by one. */
  | { kind: 'sort' }
  /** Read a group's mails aloud; without a category, the current or first group. */
  | { kind: 'read'; category: MailCategory | null }
  | { kind: 'readOne'; number: number }
  /** `except` is what was said after "except": empty if nothing recognisable was. */
  | { kind: 'act'; action: VoiceAction; target: Target; except: string | null }
  | { kind: 'keep' }
  | { kind: 'undo' }
  | { kind: 'next' }
  | { kind: 'deadlines' }
  | { kind: 'help' }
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
    ...senderNames.flatMap((name) => [`except ${name}`, `and ${name}`, `from ${name}`, `delete ${name}`]),
    '[unk]',
  ];
}

const UNKNOWN = '[unk]';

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
  'it this that the of a one ones mail email message group please as read from my in'.split(' '),
);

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
    },
    except: cut < 0 ? null : words.slice(cut + 1).join(' '),
  };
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
    const action = words[verb] === 'archive' ? 'archive' : words[verb] === 'mark' ? 'markRead' : 'trash';
    return parseAct(action, words.slice(verb + 1));
  }
  if (has('help') || /\bwhat can (?:i|you)\b/.test(words.join(' '))) return { kind: 'help' };
  if (has('sort', 'sorting')) return { kind: 'sort' };
  if (has('keep', 'skip')) return { kind: 'keep' };
  if (has('deadline', 'deadlines', 'due')) return { kind: 'deadlines' };
  const [number] = takeNumbers(words).numbers;
  if (number) return { kind: 'readOne', number };
  const { category } = takeCategory(words);
  if (category) return { kind: 'read', category };
  if (has('next', 'more', 'continue')) return { kind: 'next' };
  if (has('read')) return { kind: 'read', category: null };
  if (has('new', 'many', 'check', 'unread', 'mail', 'mails')) return { kind: 'overview' };
  if (has('yes')) return { kind: 'yes' };
  return { kind: 'unknown' };
}

/**
 * The answer to "yes or no?". Strict on purpose: only a plain "yes" counts, and
 * anything unclear around it makes it unclear. A "no" anywhere is a no.
 */
export function parseYesNo(heard: string): 'yes' | 'no' | 'stop' | null {
  const words = wordsOf(heard);
  if (words.includes('stop')) return 'stop';
  if (words.some((w) => w === 'no' || w === "don't" || w === 'cancel')) return 'no';
  return words.length > 0 && words.every((w) => w === 'yes') ? 'yes' : null;
}
