import { formatDeadline, type Deadline } from '../mail/deadline';
import type { SenderCount } from '../mail/grouping';
import { mailKey, type MailSummary } from '../mail/types';

/** Long lines are hard to follow by ear. */
const MAX_LINE_CHARS = 200;

/** Spoken numbers; mails further down a list are read without one. */
export const NUMBERS =
  'one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split(
    ' ',
  );

export type MailNotes = {
  summaries: ReadonlyMap<string, string>;
  deadlines: ReadonlyMap<string, Deadline | null>;
};

export function countOf(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? '' : 's'}`;
}

/** Leave out what sounds like noise when read aloud: links, emoji and symbols. */
export function forSpeech(text: string): string {
  const clean = text
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[\uD83C-\uDBFF][\uDC00-\uDFFF]|[\u2190-\u2BFF\uFE0F\u200D]/g, '')
    .replace(/[*_#|<>~^]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (clean.length <= MAX_LINE_CHARS) return clean;
  const cut = clean.slice(0, MAX_LINE_CHARS);
  return cut.slice(0, Math.max(cut.lastIndexOf(' '), MAX_LINE_CHARS / 2));
}

export function sentence(text: string): string {
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

export function senderName(name: string): string {
  return forSpeech(name) || 'an unknown sender';
}

/** "3 from Amazon, 1 from Swiggy, and 5 more" */
export function spokenSenders(senders: SenderCount[], max = 3): string {
  const parts = senders.slice(0, max).map((s) => `${s.count} from ${senderName(s.name)}`);
  const rest = senders.slice(max).reduce((sum, s) => sum + s.count, 0);
  if (rest > 0) parts.push(`${rest} more`);
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')}, and ${parts.at(-1)}` : (parts[0] ?? '');
}

/** The mail's deadline, unless it has passed. */
export function upcomingDeadline(mail: MailSummary, notes: MailNotes, now: number): Deadline | null {
  const deadline = notes.deadlines.get(mailKey(mail));
  return deadline && deadline.at >= now ? deadline : null;
}

function deadlineLine(mail: MailSummary, notes: MailNotes, now: number): string[] {
  const deadline = upcomingDeadline(mail, notes, now);
  return deadline ? [`Deadline: ${formatDeadline(deadline, now)}.`] : [];
}

/** One mail in a list: its number, sender, and what it's about. */
export function mailLine(mail: MailSummary, index: number, notes: MailNotes, now: number): string {
  const about = forSpeech(notes.summaries.get(mailKey(mail)) ?? mail.subject) || 'No subject';
  const number = NUMBERS[index];
  return [
    ...(number ? [`${number[0].toUpperCase()}${number.slice(1)}.`] : []),
    `From ${senderName(mail.fromName)}.`,
    sentence(about),
    ...deadlineLine(mail, notes, now),
  ].join(' ');
}

/** A single mail in more detail. */
export function mailDetails(mail: MailSummary, notes: MailNotes, now: number): string[] {
  const more = forSpeech(notes.summaries.get(mailKey(mail)) ?? mail.snippet);
  return [
    `From ${senderName(mail.fromName)}. ${sentence(forSpeech(mail.subject) || 'No subject')}`,
    ...(more ? [sentence(more)] : []),
    ...deadlineLine(mail, notes, now),
  ];
}
