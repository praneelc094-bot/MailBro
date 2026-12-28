import { findDeadline, formatDeadline } from './deadline';

/** Monday 28 December 2026, 10:00 on the phone's clock. */
const RECEIVED = new Date(2026, 11, 28, 10, 0).getTime();

function find(text: string, subject = 'Hello', receivedAt = RECEIVED): string | null {
  const deadline = findDeadline(subject, text, receivedAt);
  if (!deadline) return null;
  const d = new Date(deadline.at);
  const two = (n: number) => String(n).padStart(2, '0');
  const day = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
  return deadline.hasTime ? `${day} ${two(d.getHours())}:${two(d.getMinutes())}` : day;
}

test.each([
  ['Last date to apply: 31 December 2026', '2026-12-31'],
  ['The last date for fee payment is 5th January, 2027.', '2027-01-05'],
  ['Last date:\n31-12-2026', '2026-12-31'],
  ['Your bill is due on 02/01/2027. Amount Rs. 500', '2027-01-02'],
  ['Deadline: January 3, 2027', '2027-01-03'],
  ['Offer valid till 31st Dec', '2026-12-31'],
  ['Offer valid from 20 Dec to 31 Dec', null],
  ['Sale ends 29 Dec - 31 Dec', '2026-12-31'],
  ['Your plan expires on 2027-01-15.', '2027-01-15'],
  ['31 December is the last date to register.', '2026-12-31'],
  ['Today is the last day to save 20%', '2026-12-28'],
])('calendar dates: %s', (text, expected) => {
  expect(find(text)).toBe(expected);
});

test('a date without a year means the nearest one', () => {
  expect(find('Submit the form by 2 Jan')).toBe('2027-01-02');
});

test.each([
  ['Sale ends today!', '2026-12-28'],
  ['Offer ends tonight at midnight', '2026-12-28'],
  ['Please reply by tomorrow', '2026-12-29'],
  ['Please submit your report by Friday.', '2027-01-01'],
  ['Submit by Friday, 8 January', '2027-01-08'],
  ['Your trial expires in 3 days', '2026-12-31'],
  ['Complete your KYC before the end of the month', '2026-12-31'],
])('relative dates: %s', (text, expected) => {
  expect(find(text)).toBe(expected);
});

test.each([
  ['Deadline: 31 Dec 2026, 11:59 PM', '2026-12-31 23:59'],
  ['Please submit by 5 pm on 30 December', '2026-12-30 17:00'],
  ['Registration closes tomorrow at 6:30 p.m.', '2026-12-29 18:30'],
  ['Closing date 30/12/2026 17:00', '2026-12-30 17:00'],
  ['The link expires in 24 hours', '2026-12-29 10:00'],
])('times: %s', (text, expected) => {
  expect(find(text)).toBe(expected);
});

test.each([
  'Your order will arrive by Friday',
  "We'll reply within 2 days, by Wednesday",
  'Trains are delayed due to fog on 30 December',
  'Meeting on 30 December at 5 pm',
  'Your one-time password is valid for 4 hours',
  'Statement for the period ending 20 Dec 2026',
  'The last date was 1 December 2026',
  'Card expiry 12/08/2031',
  'Have a great weekend! See you on Monday',
  'Deadline: 31 February 2027',
  '',
])('no deadline: %s', (text) => {
  expect(find(text)).toBeNull();
});

test('reads the subject too, and ignores quoted earlier mails', () => {
  expect(find('See attached.', 'Assignment due 30 Dec')).toBe('2026-12-30');
  expect(find('Thanks!\n> Submit by 30 December')).toBeNull();
});

test('prefers a stated deadline over a vaguer date, and the earliest of several', () => {
  expect(find('Please join us before 29 December. Last date to register: 30 December')).toBe('2026-12-30');
  expect(find('Early bird ends 30 Dec. Registration closes 5 Jan.')).toBe('2026-12-30');
});

test('is shown in words', () => {
  const at = (day: number, hour = 23, minute = 59) => new Date(2026, 11, day, hour, minute).getTime();
  expect(formatDeadline({ at: at(28), hasTime: false }, RECEIVED)).toBe('today');
  expect(formatDeadline({ at: at(29, 17, 0), hasTime: true }, RECEIVED)).toMatch(/^tomorrow, 5:00\spm$/i);
  expect(formatDeadline({ at: at(31), hasTime: false }, RECEIVED)).toBe('Thu');
  expect(formatDeadline({ at: at(28 + 14), hasTime: false }, RECEIVED)).toBe('11 Jan');
});
