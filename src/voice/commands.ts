import { CATEGORY_ORDER } from '../mail/grouping';
import type { MailCategory } from '../mail/types';

/** Something the user can ask for by voice. Nothing here changes any mail. */
export type Command =
  | { kind: 'overview' }
  /** Read a group's mails aloud; without a category, the first group that has any. */
  | { kind: 'read'; category: MailCategory | null }
  | { kind: 'next' }
  | { kind: 'deadlines' }
  | { kind: 'help' }
  | { kind: 'stop' }
  | { kind: 'unknown' };

/**
 * What the recogniser listens for. Choosing between known phrases is far more
 * accurate than free dictation with a small model. "[unk]" catches everything else.
 */
export const COMMAND_PHRASES: string[] = [
  "what's new",
  'what is new',
  'any new mail',
  'any new mails',
  'how many mails',
  'how many unread mails',
  'check my mail',
  'check my mails',
  'read my mail',
  'read my mails',
  ...CATEGORY_ORDER.flatMap((category) => [category, `read ${category}`]),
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
  '[unk]',
];

/** Work out what was asked with plain keyword matching. The order matters: "stop" always wins. */
export function parseCommand(heard: string): Command {
  const text = heard
    .toLowerCase()
    .replace(/\[unk\]/g, ' ')
    .replace(/’/g, "'")
    .replace(/[^a-z' ]/g, ' ');
  const has = (pattern: RegExp) => pattern.test(text);

  if (has(/\b(?:stop|cancel|quiet|never ?mind)\b/)) return { kind: 'stop' };
  if (has(/\bhelp\b|\bwhat can (?:i|you)\b/)) return { kind: 'help' };
  if (has(/\b(?:deadlines?|due)\b/)) return { kind: 'deadlines' };
  const category = CATEGORY_ORDER.find((c) => has(new RegExp(`\\b${c.replace(/s$/, '')}s?\\b`)));
  if (category) return { kind: 'read', category };
  if (has(/\b(?:next|more|continue)\b/)) return { kind: 'next' };
  if (has(/\bread\b/)) return { kind: 'read', category: null };
  if (has(/\b(?:new|how many|overview|summary|check|unread|e?mails?)\b/)) return { kind: 'overview' };
  return { kind: 'unknown' };
}
