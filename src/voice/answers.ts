import { formatDeadline, type Deadline } from '../mail/deadline';
import { CATEGORY_LABEL, type MailGroup } from '../mail/grouping';
import { mailKey, type MailCategory, type MailSummary } from '../mail/types';
import type { Command } from './commands';

/** How many mails are read out before waiting for "next". */
export const READ_AT_ONCE = 5;
/** Long lines are hard to follow by ear. */
const MAX_LINE_CHARS = 200;

export type Inbox = {
  groups: MailGroup[];
  summaries: ReadonlyMap<string, string>;
  deadlines: ReadonlyMap<string, Deadline | null>;
};

/** Where reading a group stopped, for "next". */
export type Position = { category: MailCategory; offset: number };

export type Answer = {
  /** Spoken one after the other. */
  lines: string[];
  position: Position | null;
};

function count(n: number, noun: string): string {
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

function sentence(text: string): string {
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

function upcoming(mail: MailSummary, inbox: Inbox, now: number): Deadline | null {
  const deadline = inbox.deadlines.get(mailKey(mail));
  return deadline && deadline.at >= now ? deadline : null;
}

function describeMail(mail: MailSummary, inbox: Inbox, now: number): string {
  const about = forSpeech(inbox.summaries.get(mailKey(mail)) ?? mail.subject) || 'No subject';
  const deadline = upcoming(mail, inbox, now);
  return `From ${forSpeech(mail.fromName) || 'unknown'}. ${sentence(about)}${
    deadline ? ` Deadline: ${formatDeadline(deadline, now)}.` : ''
  }`;
}

function readGroup(group: MailGroup, offset: number, inbox: Inbox, now: number): Answer {
  const { category, label, mails } = group;
  const batch = mails.slice(offset, offset + READ_AT_ONCE);
  if (batch.length === 0) {
    return { lines: [`That's all of ${label}.`], position: null };
  }
  const end = offset + batch.length;
  const left = mails.length - end;
  return {
    lines: [
      ...(offset === 0 ? [`${label}, ${count(mails.length, 'mail')}.`] : []),
      ...batch.map((mail) => describeMail(mail, inbox, now)),
      left > 0 ? `${left} more. Say next to hear them.` : `That's all of ${label}.`,
    ],
    position: left > 0 ? { category, offset: end } : null,
  };
}

/** What to say back to a command. */
export function answer(command: Command, inbox: Inbox, position: Position | null, now = Date.now()): Answer {
  const { groups } = inbox;
  const say = (...lines: string[]): Answer => ({ lines, position });

  switch (command.kind) {
    case 'stop':
      return { lines: [], position: null };
    case 'help':
      return say("You can say: what's new, read promotions, next, any deadlines, or stop.");
    case 'unknown':
      return say("Sorry, I didn't catch that. Try: what's new, or: read promotions.");
    case 'overview': {
      const total = groups.reduce((sum, g) => sum + g.mails.length, 0);
      if (total === 0) return say('You have no unread mails.');
      const parts = groups.map((g) => `${g.mails.length} in ${g.label}`);
      return say(`You have ${count(total, 'unread mail')}.`, `${parts.join(', ')}.`);
    }
    case 'deadlines': {
      const due = groups
        .flatMap((g) => g.mails)
        .map((mail) => ({ mail, deadline: upcoming(mail, inbox, now) }))
        .filter((d): d is { mail: MailSummary; deadline: Deadline } => d.deadline !== null)
        .sort((a, b) => a.deadline.at - b.deadline.at);
      if (due.length === 0) return say("I didn't find any deadlines in your unread mails.");
      const lines = due.slice(0, READ_AT_ONCE).map((d) => describeMail(d.mail, inbox, now));
      const left = due.length - lines.length;
      return say(`${count(due.length, 'mail')} with a deadline.`, ...lines, ...(left > 0 ? [`And ${left} more.`] : []));
    }
    case 'read': {
      const group = command.category ? groups.find((g) => g.category === command.category) : groups[0];
      if (group) return readGroup(group, 0, inbox, now);
      return say(
        command.category ? `No unread mails in ${CATEGORY_LABEL[command.category]}.` : 'You have no unread mails.',
      );
    }
    case 'next': {
      const group = position && groups.find((g) => g.category === position.category);
      if (!position || !group) return say('Nothing more to read. Say read, and the name of a group.');
      return readGroup(group, position.offset, inbox, now);
    }
  }
}
