import { forSpeech, spokenSenders } from './describe';

test('leaves out links and emoji, and shortens long lines', () => {
  expect(forSpeech('🎉 50% off → https://x.in/a?b now ₹99')).toBe('50% off now ₹99');
  expect(forSpeech('word '.repeat(100)).length).toBeLessThanOrEqual(200);
});

test('sender counts add up to the whole group', () => {
  const of = (...counts: number[]) => counts.map((count, i) => ({ name: 'ABCDE'[i], address: `${i}`, count }));
  expect(spokenSenders(of(1))).toBe('1 from A');
  expect(spokenSenders(of(3, 1))).toBe('3 from A, and 1 from B');
  expect(spokenSenders(of(3, 2, 1, 1, 1))).toBe('3 from A, 2 from B, 1 from C, and 2 more');
});
