import { COMMAND_PHRASES, parseCommand } from './commands';

test.each([
  ["what's new", { kind: 'overview' }],
  ['how many unread mails', { kind: 'overview' }],
  ['read promotions', { kind: 'read', category: 'promotions' }],
  ['promotion', { kind: 'read', category: 'promotions' }],
  ['[unk] read updates please', { kind: 'read', category: 'updates' }],
  ['read my mails', { kind: 'read', category: null }],
  ['read more', { kind: 'next' }],
  ['Next', { kind: 'next' }],
  ['any deadlines', { kind: 'deadlines' }],
  ["what's due", { kind: 'deadlines' }],
  ['what can i say', { kind: 'help' }],
  ['read promotions no stop', { kind: 'stop' }],
  ['[unk]', { kind: 'unknown' }],
  ['', { kind: 'unknown' }],
  ['banana', { kind: 'unknown' }],
])('%j', (heard, command) => {
  expect(parseCommand(heard)).toEqual(command);
});

test('every phrase the recogniser listens for means something', () => {
  const useless = COMMAND_PHRASES.filter((p) => p !== '[unk]' && parseCommand(p).kind === 'unknown');
  expect(useless).toEqual([]);
});
