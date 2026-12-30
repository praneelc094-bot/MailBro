import { mentionsTime, parsePeriod } from './when';

const NOW = new Date(2026, 11, 29, 10, 0).getTime();
const DAY = 24 * 3600_000;
const midnight = new Date(2026, 11, 29).getTime();

test.each([
  ['delete mails older than a week', { after: null, before: NOW - 7 * DAY, label: 'older than 7 days' }],
  ['older than two months', { after: null, before: NOW - 60 * DAY, label: 'older than 60 days' }],
  ['three days old', { after: null, before: NOW - 3 * DAY, label: 'older than 3 days' }],
  ["today's mails", { after: midnight, before: null, label: 'from today' }],
  ['anything before today', { after: null, before: midnight, label: 'from before today' }],
  ['what came yesterday', { after: midnight - DAY, before: midnight, label: 'from yesterday' }],
  ['mails from last week', { after: NOW - 7 * DAY, before: null, label: 'from the last 7 days' }],
  ['in the past three days', { after: NOW - 3 * DAY, before: null, label: 'from the last 3 days' }],
  ['delete the old ones', null],
  ['before yesterday', null],
  ['since monday', null],
])('%s', (text, period) => {
  expect(parsePeriod(text, NOW)).toEqual(period);
  expect(mentionsTime(text)).toBe(true);
});

test('no time, no period', () => {
  expect(parsePeriod('delete everything from amazon', NOW)).toBeNull();
  expect(mentionsTime('delete everything from amazon')).toBe(false);
});
