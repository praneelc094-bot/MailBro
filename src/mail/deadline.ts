import { compactForPrompt } from '../lib/text';

/** When a mail wants something done by. Without a time, `at` is the end of that day. */
export type Deadline = { at: number; hasTime: boolean };

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** Dates further ahead than this are rarely deadlines (card expiry, copyright years, ...). */
const MAX_DAYS_AHEAD = 400;

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

const DAY = '(\\d{1,2})(?:st|nd|rd|th)?';
const MONTH =
  '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const WEEKDAY =
  '(sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:rs(?:day)?)?|fri(?:day)?|sat(?:urday)?)';
const TIME = '(\\d{1,2})(?:[:.](\\d{2}))?\\s*([ap])\\.?m\\b\\.?|\\b(\\d{1,2}):(\\d{2})\\b';

/** Words that announce a deadline by themselves. */
const STRONG_CUE =
  /\b(?:deadline|due(?!\s+to\b)|last\s+(?:date|day|chance)|closing\s+date|closes|closing|ends|ending|end(?=\s+(?:on|in|by|at|today|tonight|tomorrow)\b)|expires?|expiring|expiry|valid\s+(?:till|until|thru|through|up\s*to)|(?:no|not)\s+later\s+than|on\s+or\s+before|open\s+(?:till|until))\b/gi;

/** Words that only mean a deadline when the sentence also asks the reader to do something... */
const WEAK_CUE = /\b(?:by|before|until|till)\b/gi;
const ASKS_READER =
  /\b(?:submit|register|apply|pay|reply|respond|rsvp|complete|confirm|renew|verify|claim|redeem|enrol|enroll|join|fill|upload|shop|buy|update|sign|activate|recharge|finish|book|order|return|send|share)\b/i;
/** ...and isn't about what the sender will do ("your order will arrive by Friday"). */
const SENDER_ACTS =
  /\b(?:deliver\w*|arriv\w*|dispatch\w*|ship\w*|refund\w*|credited|receive|our\s+team|we(?:'ll|\s+will|\s+aim|\s+expect))\b/i;

/** "31 December is the last date to apply": the date comes first. */
const DATE_FIRST_CUE =
  /\b(?:is|will\s+be)\s+(?:the|your)\s+(?:(?:last|final|closing)\s+(?:date|day|chance)|deadline)\b/gi;

type FoundDay = {
  index: number;
  end: number;
  /** Midnight at the start of the day meant, or null if it isn't a real date. */
  day: Date | null;
  /** Set instead when the mail gives an exact moment ("in 5 hours"). */
  moment?: number;
  /** A calendar date rather than "Friday" or "tomorrow". */
  explicit: boolean;
};

function makeDay(year: number, month: number, day: number): Date | null {
  const date = new Date(year, month, day);
  return date.getMonth() === month && date.getDate() === day ? date : null;
}

function startOfDay(epochMs: number): Date {
  const date = new Date(epochMs);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

/** A date written without a year means the one closest to when the mail arrived. */
function closestYear(received: Date, month: number, day: number): Date | null {
  const options = [-1, 0, 1]
    .map((offset) => makeDay(received.getFullYear() + offset, month, day))
    .filter((d): d is Date => d !== null);
  const distance = (d: Date) => Math.abs(d.getTime() - received.getTime());
  return options.sort((a, b) => distance(a) - distance(b))[0] ?? null;
}

const monthIndex = (name: string) => MONTHS.indexOf(name.slice(0, 3).toLowerCase());

function dayAndMonth(received: Date, day: string, month: string, year: string | undefined): Date | null {
  return year
    ? makeDay(Number(year), monthIndex(month), Number(day))
    : closestYear(received, monthIndex(month), Number(day));
}

type Pattern = {
  regex: RegExp;
  explicit: boolean;
  read: (m: RegExpMatchArray, today: Date, receivedAt: number) => Date | null | { moment: number };
};

const PATTERNS: Pattern[] = [
  {
    regex: /\b(20\d{2})-(\d{2})-(\d{2})\b/i,
    explicit: true,
    read: (m) => makeDay(Number(m[1]), Number(m[2]) - 1, Number(m[3])),
  },
  {
    // Day first, as written in India; swapped only if that can't be a date.
    regex: /\b(\d{1,2})[/.-](\d{1,2})[/.-](20\d{2}|\d{2})\b/i,
    explicit: true,
    read: (m) => {
      const year = Number(m[3].length === 2 ? `20${m[3]}` : m[3]);
      return makeDay(year, Number(m[2]) - 1, Number(m[1])) ?? makeDay(year, Number(m[1]) - 1, Number(m[2]));
    },
  },
  {
    regex: new RegExp(`\\b${DAY}[\\s-]*(?:of\\s+)?${MONTH}\\b(?:[\\s,-]*(20\\d{2}))?`, 'i'),
    explicit: true,
    read: (m, today) => dayAndMonth(today, m[1], m[2], m[3]),
  },
  {
    regex: new RegExp(`\\b${MONTH}\\s+${DAY}\\b(?:,?\\s+(20\\d{2}))?`, 'i'),
    explicit: true,
    read: (m, today) => dayAndMonth(today, m[2], m[1], m[3]),
  },
  {
    regex: /\b(?:today|tonight|midnight|eod|end\s+of\s+(?:the\s+)?day)\b/i,
    explicit: false,
    read: (_, today) => today,
  },
  { regex: /\btomorrow\b/i, explicit: false, read: (_, today) => addDays(today, 1) },
  {
    regex: /\bend\s+of\s+(?:the\s+|this\s+)?month\b/i,
    explicit: false,
    read: (_, today) => new Date(today.getFullYear(), today.getMonth() + 1, 0),
  },
  {
    regex: /\b(?:in|within)\s+(?:the\s+next\s+)?(\d{1,3})\s*(hour|hr|day|week)s?\b/i,
    explicit: false,
    read: (m, today, receivedAt) => {
      const n = Number(m[1]);
      const unit = m[2].toLowerCase();
      if (unit === 'day') return addDays(today, n);
      if (unit === 'week') return addDays(today, n * 7);
      return { moment: receivedAt + n * HOUR_MS };
    },
  },
  {
    // The next such day after the mail arrived. "Next Friday" is ambiguous; the earlier one is safer.
    regex: new RegExp(`\\b${WEEKDAY}\\b`, 'i'),
    explicit: false,
    read: (m, today) => {
      const wanted = WEEKDAYS.indexOf(m[1].slice(0, 3).toLowerCase());
      return addDays(today, (wanted - today.getDay() + 7) % 7);
    },
  },
];

/** The first date in some text. */
function findDay(text: string, receivedAt: number): FoundDay | null {
  const today = startOfDay(receivedAt);
  const found: FoundDay[] = [];
  for (const { regex, explicit, read } of PATTERNS) {
    const match = text.match(regex);
    if (!match || match.index === undefined) continue;
    const value = read(match, today, receivedAt);
    const span = { index: match.index, end: match.index + match[0].length, explicit };
    if (value && 'moment' in value) found.push({ ...span, day: null, moment: value.moment });
    else found.push({ ...span, day: value });
  }
  found.sort((a, b) => a.index - b.index);
  const first = found[0];
  if (!first) return null;
  // "Friday, 2 January" and "midnight on 31 Dec": the calendar date says it exactly.
  const exact = found.find((f) => f.explicit && f.index >= first.end && f.index - first.end <= 8);
  const start = !first.explicit && exact ? exact : first;
  // "20 Dec to 31 Dec": the deadline is where the range ends.
  const range = text.slice(start.end).match(/^\s*(?:to|till|until|-|–)\s*/i);
  if (range) {
    const offset = start.end + range[0].length;
    const last = findDay(text.slice(offset), receivedAt);
    if (last && last.index <= 1) return { ...last, index: start.index, end: offset + last.end };
  }
  return start;
}

/** A clock time as minutes after midnight. */
function readTime(m: RegExpMatchArray): number | null {
  const [, hour12, minute12, half, hour24, minute24] = m;
  const hour = Number(hour12 ?? hour24);
  const minute = Number(minute12 ?? minute24 ?? 0);
  if (minute > 59) return null;
  if (half) {
    if (hour < 1 || hour > 12) return null;
    return ((hour % 12) + (half.toLowerCase() === 'p' ? 12 : 0)) * 60 + minute;
  }
  return hour > 23 ? null : hour * 60 + minute;
}

/** The time that goes with a date: just after it ("31 Dec, 5 pm") or before it ("5 pm on 31 Dec"). */
function timeAround(before: string, after: string): number | null {
  const later = after.match(new RegExp(`^[\\s,(|-]*(?:at|by|before|@)?\\s*(?:${TIME})`, 'i'));
  const match = later ?? before.match(new RegExp(TIME, 'i'));
  return match ? readTime(match) : null;
}

function toDeadline(found: FoundDay, minutes: number | null): Deadline | null {
  if (found.moment !== undefined) return { at: found.moment, hasTime: true };
  if (!found.day) return null;
  const { day } = found;
  const [hour, minute] = minutes === null ? [23, 59] : [Math.floor(minutes / 60), minutes % 60];
  return {
    at: new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, minute).getTime(),
    hasTime: minutes !== null,
  };
}

function sentences(text: string): string[] {
  return compactForPrompt(text, 8000)
    .replace(/’/g, "'")
    .replace(/\b(jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec|rs|no)\.\s/gi, '$1 ')
    // A label and its value are often on separate lines: "Last date:\n31 December".
    .replace(/(:|\b(?:deadline|due|date|expires|ends|by|before|till|until|on))[ ]*\n/gi, '$1 ')
    .split(/\n|[!?]\s|\.\s+(?=[A-Z0-9₹])/);
}

/**
 * The deadline a mail states, worked out with plain rules from its own words.
 * Looks for a date right after a word like "due", "last date" or "ends". Returns
 * null if there is none, or it had already passed when the mail arrived.
 */
export function findDeadline(subject: string, text: string, receivedAt: number): Deadline | null {
  const earliest = startOfDay(receivedAt).getTime();
  const latest = receivedAt + MAX_DAYS_AHEAD * DAY_MS;
  const strong: Deadline[] = [];
  const weak: Deadline[] = [];

  const add = (list: Deadline[], deadline: Deadline | null) => {
    if (deadline && deadline.at >= earliest && deadline.at <= latest) list.push(deadline);
  };
  const scanAfter = (sentence: string, cue: RegExp, maxGap: number, list: Deadline[]) => {
    for (const match of sentence.matchAll(cue)) {
      const rest = sentence.slice(match.index + match[0].length);
      const found = findDay(rest.slice(0, 90), receivedAt);
      if (!found || found.index > maxGap) continue;
      add(list, toDeadline(found, timeAround(rest.slice(0, found.index), rest.slice(found.end))));
    }
  };

  for (const sentence of sentences(`${subject}\n${text}`)) {
    for (const match of sentence.matchAll(DATE_FIRST_CUE)) {
      const before = sentence.slice(Math.max(0, match.index - 30), match.index);
      const found = findDay(before, receivedAt);
      if (found) add(strong, toDeadline(found, null));
    }
    scanAfter(sentence, STRONG_CUE, 40, strong);
    if (ASKS_READER.test(sentence) && !SENDER_ACTS.test(sentence)) scanAfter(sentence, WEAK_CUE, 25, weak);
  }

  const candidates = strong.length > 0 ? strong : weak;
  return candidates.sort((a, b) => a.at - b.at)[0] ?? null;
}

/** "today, 5:00 pm", "tomorrow", "Fri" within a week, otherwise "31 Dec". */
export function formatDeadline({ at, hasTime }: Deadline, now = Date.now()): string {
  const date = new Date(at);
  const days = Math.round((startOfDay(at).getTime() - startOfDay(now).getTime()) / DAY_MS);
  let day: string;
  if (days === 0) day = 'today';
  else if (days === 1) day = 'tomorrow';
  else if (days > 1 && days < 7) day = date.toLocaleDateString('en-IN', { weekday: 'short' });
  else day = date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  if (!hasTime) return day;
  return `${day}, ${date.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true })}`;
}
