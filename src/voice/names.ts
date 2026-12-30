import { sound } from './sound';

/**
 * The speech model can only hear words from its fixed list, and most Indian company names and
 * many first names aren't on it. For those it listens for words from the list that sound the
 * same, such as "flip cart", and what it hears is then turned back into the name.
 */

/** Better than what `split` finds, or names it finds nothing for. */
export const BY_HAND: Record<string, string[]> = {
  ajio: ['a geo', 'ah geo'],
  canva: ['canvas', 'can wa'],
  cred: ['creed', 'crate'],
  github: ['get hub', 'gift hub'],
  hostinger: ['hosting er', 'host inger', 'hosting a'],
  internshala: ['intern shah la', 'interns halla'],
  jio: ['geo', 'gee oh'],
  linkedin: ['linked in', 'link din'],
  meesho: ['me show', 'mee show'],
  myntra: ['mint ra', 'mean ra'],
  naukri: ['now cree', 'nock ree', 'nau cry'],
  neha: ['nay ha', 'ne ha'],
  nptel: ['n. p. tell', 'n. p. tel'],
  nykaa: ['nike a', 'nigh ka', 'ni ka'],
  paytm: ['pay t. m.', 'pay tim'],
  phonepe: ['phone pay'],
  pooja: ['poo ja', 'pooh jaw'],
  priya: ['pre ya', 'pri ya'],
  quora: ['core a', 'quo ra'],
  swiggy: ['swig e', 'swig gee', 'sweet gee'],
  udemy: ['you demi', 'you the me'],
  zepto: ['zap toe', 'step toe'],
  zomato: ['tomato', 'zoe motto', 'so motto'],
};

/** How many ways to listen for one word. More would only make them easier to mix up. */
const MAX_WAYS = 3;

let vocabulary: Map<string, string[]> | null = null;

/** Every word the speech model knows, by how it sounds. Loaded on first use, because it's long. */
function knownWords(): Map<string, string[]> {
  if (!vocabulary) {
    const lines = (require('./vocabulary.json') as string).split('\n');
    vocabulary = new Map(
      lines.map((line) => {
        const [key, ...words] = line.split(' ');
        return [key, words.length > 0 ? words : [key]];
      }),
    );
  }
  return vocabulary;
}

/** True if the speech model can hear this word as it is. */
export function isKnown(word: string): boolean {
  if (/^[a-z]\.$/.test(word)) return true; // a letter, as in "s. b. i."
  return knownWords().get(sound(word))?.includes(word) ?? false;
}

/** The known word that sounds like `part`, spelled as closely as possible. */
function soundsLike(part: string): string | null {
  const words = knownWords().get(sound(part)) ?? [];
  if (words.includes(part)) return part;
  const far = (word: string) => Math.abs(word.length - part.length);
  return [...words].filter((w) => !w.includes("'")).sort((a, b) => far(a) - far(b))[0] ?? null;
}

/** Split a word into two or, failing that, three known words that sound like it, the best first. */
function split(word: string): string[] {
  const found: { words: string[]; parts: string[] }[] = [];
  const attempt = (...parts: string[]) => {
    const words = parts.map(soundsLike);
    if (words.every((w) => w !== null)) found.push({ parts, words });
  };
  attempt(word);
  for (let i = 2; i <= word.length - 2; i++) attempt(word.slice(0, i), word.slice(i));
  if (found.length === 0) {
    for (let i = 2; i <= word.length - 4; i++) {
      for (let j = i + 2; j <= word.length - 2; j++) attempt(word.slice(0, i), word.slice(i, j), word.slice(j));
    }
  }
  const respelled = ({ words, parts }: (typeof found)[number]) => words.filter((w, i) => w !== parts[i]).length;
  const shortest = ({ parts }: (typeof found)[number]) => Math.min(...parts.map((p) => p.length));
  return found
    .sort((a, b) => respelled(a) - respelled(b) || shortest(b) - shortest(a))
    .map(({ words }) => words.join(' '));
}

const cache = new Map<string, string[]>();

/**
 * What to listen for to hear `word`, the best way first. Empty if there is no way.
 * `written` is the word as it stands in the name: "SBI" is probably said letter by letter.
 */
export function waysToHear(word: string, written = word): string[] {
  const key = `${word} ${written}`;
  let ways = cache.get(key);
  if (!ways) {
    if (isKnown(word)) {
      ways = [word];
    } else {
      const letters = /^[A-Z]{2,5}$/.test(written) || (word.length <= 6 && !/[aeiouy]/.test(word));
      ways = [
        ...(BY_HAND[word] ?? []),
        ...(letters ? [[...word].map((letter) => `${letter}.`).join(' ')] : []),
        ...split(word),
      ].filter((way) => way.split(' ').every(isKnown));
      ways = [...new Set(ways)].slice(0, MAX_WAYS);
    }
    cache.set(key, ways);
  }
  return ways;
}
