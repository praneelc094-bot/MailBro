import { groupMails } from '../mail/grouping';
import type { MailCategory, MailSummary } from '../mail/types';
import { answer, forSpeech, type Inbox } from './answers';

const NOW = new Date(2026, 11, 28, 10, 0).getTime();

function mail(id: string, category: MailCategory, fromName = 'Shop'): MailSummary {
  return {
    id,
    provider: 'gmail',
    account: 'me',
    fromName,
    fromAddress: `${fromName}@x.in`,
    subject: `Subject ${id}`,
    snippet: '',
    receivedAt: 1000 - Number(id),
    category,
  };
}

function inbox(mails: MailSummary[], extra: Partial<Inbox> = {}): Inbox {
  return { groups: groupMails(mails, []), summaries: new Map(), deadlines: new Map(), ...extra };
}

test('overview counts each group', () => {
  const box = inbox([mail('1', 'primary'), mail('2', 'promotions'), mail('3', 'promotions')]);
  expect(answer({ kind: 'overview' }, box, null, NOW).lines).toEqual([
    'You have 3 unread mails.',
    '1 in Primary, 2 in Promotions.',
  ]);
  expect(answer({ kind: 'overview' }, inbox([]), null, NOW).lines).toEqual(['You have no unread mails.']);
});

test('reads the summary, or the subject if there is none, with an upcoming deadline', () => {
  const box = inbox([mail('1', 'primary', 'College'), mail('2', 'primary')], {
    summaries: new Map([['gmail:1', 'Fees are due']]),
    deadlines: new Map([
      ['gmail:1', { at: NOW + 24 * 3600_000, hasTime: false }],
      ['gmail:2', { at: NOW - 1, hasTime: true }],
    ]),
  });
  expect(answer({ kind: 'read', category: null }, box, null, NOW).lines).toEqual([
    'Primary, 2 mails.',
    'From College. Fees are due. Deadline: tomorrow.',
    'From Shop. Subject 2.',
    "That's all of Primary.",
  ]);
});

test('reads a long group five at a time, and "next" carries on', () => {
  const box = inbox(Array.from({ length: 7 }, (_, i) => mail(String(i + 1), 'promotions')));
  const first = answer({ kind: 'read', category: 'promotions' }, box, null, NOW);
  expect(first.lines).toHaveLength(7);
  expect(first.lines.at(-1)).toBe('2 more. Say next to hear them.');
  const second = answer({ kind: 'next' }, box, first.position, NOW);
  expect(second.lines).toEqual(['From Shop. Subject 6.', 'From Shop. Subject 7.', "That's all of Promotions."]);
  expect(second.position).toBeNull();
});

test('an unclear command keeps your place, stop forgets it', () => {
  const position = { category: 'promotions' as const, offset: 5 };
  expect(answer({ kind: 'unknown' }, inbox([]), position, NOW).position).toBe(position);
  expect(answer({ kind: 'stop' }, inbox([]), position, NOW)).toEqual({ lines: [], position: null });
});

test('empty groups and nothing to continue are said plainly', () => {
  expect(answer({ kind: 'read', category: 'social' }, inbox([]), null, NOW).lines).toEqual([
    'No unread mails in Social.',
  ]);
  expect(answer({ kind: 'next' }, inbox([]), null, NOW).lines[0]).toMatch(/^Nothing more/);
});

test('deadlines are read soonest first', () => {
  const box = inbox([mail('1', 'primary', 'Bank'), mail('2', 'promotions', 'Exam')], {
    deadlines: new Map([
      ['gmail:1', { at: NOW + 50 * 3600_000, hasTime: false }],
      ['gmail:2', { at: NOW + 3600_000, hasTime: false }],
    ]),
  });
  const { lines } = answer({ kind: 'deadlines' }, box, null, NOW);
  expect(lines[0]).toBe('2 mails with a deadline.');
  expect(lines[1]).toMatch(/^From Exam/);
  expect(lines[2]).toMatch(/^From Bank/);
});

test('leaves out links and emoji, and shortens long lines', () => {
  expect(forSpeech('🎉 50% off → https://x.in/a?b now ₹99')).toBe('50% off now ₹99');
  expect(forSpeech('word '.repeat(100)).length).toBeLessThanOrEqual(200);
});
