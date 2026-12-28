/** Split a From header such as `"Amazon.in" <store-news@amazon.in>` into name and address. */
export function parseAddress(header: string): { name: string; address: string } {
  const match = header.match(/^\s*(?:"?([^"<]*?)"?\s*)?<([^>]+)>\s*$/);
  if (match) {
    const address = match[2].trim();
    return { name: match[1]?.trim() || address, address };
  }
  const address = header.trim();
  return { name: address, address };
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  zwnj: '\u200C',
  zwj: '\u200D',
  shy: '\u00AD',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  bull: '•',
  middot: '·',
  copy: '©',
  reg: '®',
  trade: '™',
  euro: '€',
  pound: '£',
};

/** Decode the HTML entities Gmail puts in message snippets (&#39;, &amp;, ...). */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] === '#') {
      const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : whole;
    }
    return NAMED_ENTITIES[code.toLowerCase()] ?? whole;
  });
}

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/**
 * Decode base64 or base64url (what Gmail uses for message bodies) into UTF-8
 * text. Written out by hand because Hermes has no TextDecoder to rely on.
 */
export function decodeBase64Utf8(data: string): string {
  const clean = data.replace(/-/g, '+').replace(/_/g, '/').replace(/[^A-Za-z0-9+/]/g, '');
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const char of clean) {
    buffer = (buffer << 6) | BASE64.indexOf(char);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  let percentEncoded = '';
  for (const byte of bytes) percentEncoded += `%${byte.toString(16).padStart(2, '0')}`;
  try {
    return decodeURIComponent(percentEncoded);
  } catch {
    // Not valid UTF-8 (e.g. an old Latin-1 mail): fall back to one char per byte.
    return String.fromCharCode(...bytes);
  }
}

/** Plain text from an HTML mail body: no tags, styles, scripts or entities. */
export function htmlToText(html: string): string {
  return decodeEntities(
    html
      .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<(br|\/p|\/div|\/tr|\/li|\/h[1-6])\b[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, ' '),
  );
}

/** The first `max` characters, without splitting an emoji in half. */
export function cutText(text: string, max: number): string {
  return text.slice(0, max).replace(/[\uD800-\uDBFF]$/, '');
}

/** Characters that show nothing. Marketing mails pad their preview text with hundreds of them. */
const INVISIBLE = /[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180E\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g;

/** Joiners matter inside words (Hindi) and emoji, so only drop ones standing alone. */
const LONE_JOINERS = /(^|\s)[\u200C\u200D]+(?=\s|$)/g;

/**
 * Shrink mail text for the on-device model: drop links, invisible padding and quoted
 * replies, collapse whitespace, and cut to `maxChars` (shorter prompts run faster).
 */
export function compactForPrompt(text: string, maxChars = 1200): string {
  const compact = text
    .replace(/https?:\/\/\S+/g, '')
    .replace(INVISIBLE, '')
    .replace(LONE_JOINERS, '$1')
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('>')) // quoted earlier messages
    .join('\n')
    .replace(/[ \t ]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
  if (compact.length <= maxChars) return compact;
  const cut = cutText(compact, maxChars);
  const lastSpace = cut.lastIndexOf(' ');
  return `${cut.slice(0, lastSpace > maxChars * 0.8 ? lastSpace : maxChars)}…`;
}

/** "14:05" for today, "Mon" within a week, otherwise "12 Nov". */
export function formatReceived(epochMs: number, now = Date.now()): string {
  const date = new Date(epochMs);
  const today = new Date(now);
  if (date.toDateString() === today.toDateString()) {
    return date.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false });
  }
  if (now - epochMs < 6 * 24 * 60 * 60 * 1000) {
    return date.toLocaleDateString('en-IN', { weekday: 'short' });
  }
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}
