import type { Request } from '../ai/commandPrompt';
import { parseCommand } from './commands';
import { decide, toCommand } from './understand';

const NOW = new Date(2026, 11, 29, 10, 0).getTime();
const senders = ['Amazon', 'Flipkart'].map((name) => ({ name, address: `${name}@x.in`, count: 1 }));
const request = (some: Partial<Request>): Request => ({ do: 'other', group: null, sender: null, keep: null, about: '', ...some });

const freely = (...said: string[]) => decide({ said, free: true }, senders);

test.each([
  ['Delete promotions.', 'delete promotions'],
  ['Hey, could you please read them now?', 'read them'],
  ["What's in Flipkart's mail?", "what's in flipkart mail"],
  ['read the mail from Flip Kart', 'read the mail from flipkart'],
  ['Read the 2nd one', 'read the second one'],
  ['delete all but Amazon', 'delete all but amazon'],
  ['Read number 3', 'read number three'],
  ['Any new e-mails?', 'any new emails'],
  ['Amazon', 'amazon'],
])('the rules handle what they fully understand: %s', (said, say) => {
  expect(freely(said)).toEqual({ say, ask: null });
});

test.each([
  'delete all those silly offers',
  "delete all but today's",
  'do not delete all',
  'delete all older than a week',
  'except amazon delete all',
  'delete promotions but only the old ones',
])('anything else goes to the model: %s', (said) => {
  const { say, ask } = freely(said);
  expect(ask).toEqual({ said, perhaps: '' });
  // If the model can't answer, no change is suggested.
  expect(parseCommand(say).kind).toBe('unknown');
});

test('other ways it may have been heard', () => {
  expect(freely('read promo shuns', 'read promotions')).toEqual({ say: 'read promotions', ask: null });
  // Too risky for a change.
  expect(freely('delete old promotions', 'delete all promotions').ask).toEqual({
    said: 'delete old promotions',
    perhaps: 'delete all promotions',
  });
  expect(freely('huh').ask).toBeNull();
});

test('Vosk only hears its own phrases, so the model is never asked', () => {
  expect(decide({ said: ['delete all [unk]'], free: false }, senders)).toEqual({ say: 'delete all [unk]', ask: null });
});

test('a change the model understood', () => {
  expect(toCommand(request({ do: 'delete', group: 'promotions', keep: 'Amazon' }), 'bin the promotions but not amazon', NOW)).toEqual({
    kind: 'act',
    action: 'trash',
    target: { category: 'promotions', number: null, sender: null, plural: true },
    except: 'amazon',
  });
  expect(toCommand(request({ do: 'archive', about: 'cricket' }), 'archive the cricket mails older than a week', NOW)).toMatchObject({
    kind: 'act',
    target: { filter: { about: ['cricket'], period: { label: 'older than 7 days' } } },
  });
});

test.each([
  ['delete promotions except the bank', { group: 'promotions' as const }],
  ["delete everything but today's mails", {}],
  ['delete all amazon mails but not the ones from today', { sender: 'Amazon', keep: 'Amazon' }],
  ['delete the old promotions', { group: 'promotions' as const }],
  ['delete stuff', {}],
  ['delete all of it', { keep: 'Amazon' }],
  ['delete the mails', { about: 'cricket' }],
])('half understood, so nothing changes: %s', (said, some) => {
  expect(toCommand(request({ do: 'delete', ...some }), said, NOW)).toEqual({ kind: 'unclear' });
});

test('questions and other requests', () => {
  expect(toCommand(request({ do: 'read', about: 'exam fee' }), 'when is my exam fee due', NOW)).toEqual({
    kind: 'find',
    category: null,
    sender: null,
    filter: { about: ['exam', 'fee'], period: null },
  });
  expect(toCommand(request({ do: 'read' }), 'what came today', NOW)).toMatchObject({ kind: 'find', filter: { period: { label: 'from today' } } });
  expect(toCommand(request({ do: 'move_sender', sender: 'Amazon' }), 'move amazon', NOW)).toEqual({ kind: 'unclear' });
  expect(toCommand(request({}), 'write to my teacher', NOW)).toEqual({ kind: 'unable' });
});
