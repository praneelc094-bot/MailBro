import { NUMBERS } from './describe';

/** Mails received in this stretch of time, and how to say it: "older than 7 days". */
export type Period = { after: number | null; before: number | null; label: string };

const DAY = 24 * 60 * 60 * 1000;
const UNIT_DAYS: Record<string, number> = { day: 1, week: 7, month: 30, year: 365 };

/** Any sign that a time is meant. If `parsePeriod` then finds none, the request wasn't fully understood. */
const TIME_WORDS =
  /\b(?:old|older|oldest|before|since|newer|recent|today|today's|yesterday|yesterday's|tonight|morning|days?|weeks?|months?|years?|hours?|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/;

export function mentionsTime(text: string): boolean {
  return TIME_WORDS.test(text);
}

function countOfDays(amount: string | undefined, unit: string): number | null {
  const n = !amount || /^(?:a|an|one|the)$/.test(amount) ? 1 : NUMBERS.indexOf(amount) + 1 || Number(amount);
  return n > 0 ? n * UNIT_DAYS[unit] : null;
}

const daysLabel = (days: number) => (days === 1 ? 'a day' : `${days} days`);

/** The period named in `text`, worked out with plain rules: a small model is bad at dates. */
export function parsePeriod(text: string, now: number): Period | null {
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  if (/\b(?:before|older than) today\b/.test(text)) return { after: null, before: midnight, label: 'from before today' };
  if (/\b(?:before|older than) yesterday\b/.test(text)) return null; // rare, and easy to get wrong
  if (/\btoday(?:'s)?\b/.test(text)) return { after: midnight, before: null, label: 'from today' };
  if (/\byesterday(?:'s)?\b/.test(text)) {
    const start = new Date(midnight);
    start.setDate(start.getDate() - 1);
    return { after: start.getTime(), before: midnight, label: 'from yesterday' };
  }

  const old =
    /\b(?:older than|more than|over|before)(?: the)?(?: last| past)? (?:(\S+) )?(day|week|month|year)s?\b/.exec(text) ??
    /\b(\S+) (day|week|month|year)s? (?:old|ago)\b/.exec(text);
  if (old) {
    const days = countOfDays(old[1], old[2]);
    return days ? { after: null, before: now - days * DAY, label: `older than ${daysLabel(days)}` } : null;
  }
  const recent = /\b(?:last|past|this|since last)(?: (\S+))? (day|week|month|year)s?\b/.exec(text);
  if (recent) {
    const days = countOfDays(recent[1], recent[2]);
    return days ? { after: now - days * DAY, before: null, label: `from the last ${days === 1 ? 'day' : `${days} days`}` } : null;
  }
  return null;
}
