import type { SenderCount } from '../mail/grouping';
import { takeNumbers } from './commands';
import { waysToHear } from './names';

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

/** For each word of `spokenWords`: how it's written, and what to listen for. */
function hearable(name: string): { word: string; ways: string[] }[] {
  const written = new Map((name.match(/[a-z']+/gi) ?? []).map((w) => [w.toLowerCase(), w]));
  return spokenWords(name).map((word) => ({ word, ways: waysToHear(word, written.get(word)) }));
}

/** What to listen for: each sender's full name and first word, or what sounds like them. */
export function senderPhrases(senders: SenderCount[], max = 40): string[] {
  const phrases = senders.slice(0, max).flatMap((s) => {
    const words = hearable(s.name).filter(({ ways }) => ways.length > 0);
    return words.length > 0 ? [words.map(({ ways }) => ways[0]).join(' '), ...words[0].ways] : [];
  });
  return [...new Set(phrases)];
}

/** Shorter names could be found by chance across other words. */
const MIN_JOINED = 5;

/** Turn what sounds like a sender's name back into the name: "flip cart" is "flipkart". */
export function restoreNames(heard: string, senders: SenderCount[]): string {
  const words = senders.flatMap((s) => hearable(s.name));
  const real = new Set(words.map(({ word }) => word));
  const swaps = words
    .flatMap(({ word, ways }) => ways.filter((way) => !real.has(way)).map((way) => ({ way, word })))
    .sort((a, b) => b.way.length - a.way.length);
  let text = ` ${heard} `;
  for (const { way, word } of swaps) text = text.replaceAll(` ${way} `, ` ${word} `);
  // Names also get written apart, together or with 's: "make my trip's" is "makemytrip".
  const names = new Set(senders.flatMap((s) => [spokenWords(s.name).join(' '), ...spokenWords(s.name)]));
  for (const name of [...names].sort((a, b) => b.length - a.length)) {
    const letters = [...name.replace(/ /g, '')];
    if (letters.length < MIN_JOINED) continue;
    text = text.replace(new RegExp(` ${letters.join(' ?')}(?:'s)?(?= )`, 'g'), ` ${name}`);
  }
  return text.trim();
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
