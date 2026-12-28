import { commandPhrases, parseCommand, parseYesNo, YES_NO_PHRASES } from './commands';

const act = (action: string, target: object = {}, except: string | null = null) => ({
  kind: 'act',
  action,
  target: { category: null, number: null, sender: null, plural: false, ...target },
  except,
});

test.each([
  ["what's new", { kind: 'overview' }],
  ['how many unread mails', { kind: 'overview' }],
  ['check my mail', { kind: 'overview' }],
  ['sort my mail', { kind: 'sort' }],
  ['start sorting', { kind: 'sort' }],
  ['read promotions', { kind: 'read', category: 'promotions' }],
  ['promotion', { kind: 'read', category: 'promotions' }],
  ['[unk] read updates please', { kind: 'read', category: 'updates' }],
  ['read them', { kind: 'read', category: null }],
  ['read the second one', { kind: 'readOne', number: 2 }],
  ['read number twelve', { kind: 'readOne', number: 12 }],
  ['read more', { kind: 'next' }],
  ['Next', { kind: 'next' }],
  ['any deadlines', { kind: 'deadlines' }],
  ['what can i say', { kind: 'help' }],
  ['keep them', { kind: 'keep' }],
  ['undo that', { kind: 'undo' }],
  ['yes', { kind: 'yes' }],
  ["no don't", { kind: 'no' }],
  ["don't delete them", { kind: 'no' }],
  ['delete all no stop', { kind: 'stop' }],
  ['delete', act('trash')],
  ['delete it', act('trash')],
  ['delete these', act('trash', { plural: true })],
  ['archive promotions', act('archive', { category: 'promotions' })],
  ['mark all as read', act('markRead', { plural: true })],
  ['mark the first one as read', act('markRead', { number: 1 })],
  ['delete the second one', act('trash', { number: 2 })],
  ['delete amazon', act('trash', { sender: 'amazon' })],
  ['delete everything from amazon pay', act('trash', { sender: 'amazon pay', plural: true })],
  ['delete all except amazon and flipkart', act('trash', { plural: true }, 'amazon and flipkart')],
  ['delete all except', act('trash', { plural: true }, '')],
  ['delete all except [unk]', act('trash', { plural: true }, '[unk]')],
  // Anything not understood must narrow the target, never widen it to the whole group.
  ['delete [unk]', act('trash', { sender: '[unk]' })],
  ['delete mark', act('trash', { sender: 'mark' })],
  ['delete number one and number two', act('trash', { sender: '[unk]' })],
  ['[unk]', { kind: 'unknown' }],
  ['', { kind: 'unknown' }],
  ['banana', { kind: 'unknown' }],
])('%j', (heard, command) => {
  expect(parseCommand(heard)).toEqual(command);
});

test('every phrase the recogniser listens for means something', () => {
  const useless = commandPhrases([]).filter(
    (p) => !/^(?:\[unk\]|and .*|except .*)$/.test(p) && parseCommand(p).kind === 'unknown',
  );
  expect(useless).toEqual([]);
});

test('only a plain yes is a yes', () => {
  expect(parseYesNo('yes')).toBe('yes');
  expect(parseYesNo('yes yes')).toBe('yes');
  for (const unclear of ['[unk] yes', 'yes [unk]', 'yes delete', 'ok', '', '[unk]']) expect(parseYesNo(unclear)).toBeNull();
  for (const no of ['no', 'yes no', "no don't", 'cancel', 'yes cancel']) expect(parseYesNo(no)).toBe('no');
  expect(parseYesNo('yes stop')).toBe('stop');
  expect(YES_NO_PHRASES.filter((p) => parseYesNo(p) === 'yes')).toEqual(['yes']);
});
