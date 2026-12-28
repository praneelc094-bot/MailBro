import type { SenderCount } from '../mail/grouping';
import { takeNumbers } from './commands';

/** Parts of sender names people don't say, or that would match far too much. */
const SKIPPED = new Set(
  'the in com co org net ltd pvt limited private inc llp noreply reply no do not donotreply via team mail email newsletter notifications notification alerts alert info support'.split(
    ' ',
  ),
);

/** The words of a sender's name as someone would say them: "Amazon.in" is "amazon". */
export function spokenWords(name: string): string[] {
  return (name.toLowerCase().match(/[a-z']+/g) ?? []).filter((w) => w.length > 1 && !SKIPPED.has(w));
}

/** What to listen for: each sender's full name and first word. */
export function senderPhrases(senders: SenderCount[], max = 40): string[] {
  const phrases = senders.slice(0, max).flatMap((s) => {
    const words = spokenWords(s.name);
    return words.length > 0 ? [words.join(' '), words[0]] : [];
  });
  return [...new Set(phrases)];
}

/** Said around names without meaning anything by themselves. */
const JOINING = new Set('and from the one ones mail mails please for'.split(' '));

export type SenderMatch = {
  senders: SenderCount[];
  /** Numbers said instead of names, e.g. "the second one". */
  numbers: number[];
  /** True only if everything said was understood. */
  sure: boolean;
};

/**
 * Which senders `text` names. If any part of it wasn't understood, `sure` is false,
 * so the caller asks again rather than acting on half of what was said.
 */
export function matchSenders(text: string, senders: SenderCount[]): SenderMatch {
  const { numbers, rest } = takeNumbers(text.split(' ').filter(Boolean));
  const named = senders
    .map((sender) => ({ sender, words: spokenWords(sender.name) }))
    .filter(({ words }) => words.length > 0);

  // Longest names first, each taking its words with it: "amazon pay" isn't also "amazon".
  let said = ` ${rest.join(' ')} `;
  const spoken = new Set<string>();
  for (const name of new Set(named.map(({ words }) => words.join(' ')).sort((a, b) => b.length - a.length))) {
    if (!said.includes(` ${name} `)) continue;
    spoken.add(name);
    said = said.replaceAll(` ${name} `, ' | ');
  }
  const full = named.filter(({ words }) => spoken.has(words.join(' ')));
  const covered = new Set(full.flatMap(({ words }) => words));
  // "amazon" alone also means Amazon Pay, unless a sender has exactly that name.
  const byFirstWord = named.filter(({ words }) => !covered.has(words[0]) && rest.includes(words[0]));
  for (const { words } of byFirstWord) for (const word of words) covered.add(word);

  const hits = [...full, ...byFirstWord].map(({ sender }) => sender);
  const missed = rest.some((word) => !covered.has(word) && !JOINING.has(word));
  // Ending in "and" means a name after it was dropped.
  const cutOff = rest.at(-1) === 'and';
  return { senders: hits, numbers, sure: hits.length + numbers.length > 0 && !missed && !cutOff };
}
