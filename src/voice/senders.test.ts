import { matchSenders, senderPhrases } from './senders';

const senders = ['Amazon', 'Amazon Pay', 'Flipkart.com', 'The Hindu', 'हिन्दी', 'Yes Bank'].map((name, i) => ({
  name,
  address: `s${i}@x.in`,
  count: 1,
}));
const names = (text: string) => {
  const { senders: hits, sure } = matchSenders(text, senders);
  return [hits.map((s) => s.name).sort(), sure];
};

test('listens for names the way people say them', () => {
  expect(senderPhrases(senders)).toEqual(['amazon', 'amazon pay', 'flipkart', 'hindu', 'yes bank', 'yes']);
});

test('finds the senders named', () => {
  expect(names('amazon')).toEqual([['Amazon'], true]);
  expect(names('amazon pay')).toEqual([['Amazon Pay'], true]);
  expect(names('amazon and amazon pay')).toEqual([['Amazon', 'Amazon Pay'], true]);
  expect(names('the hindu and flipkart please')).toEqual([['Flipkart.com', 'The Hindu'], true]);
  expect(matchSenders('amazon', senders.slice(1)).senders.map((s) => s.name)).toEqual(['Amazon Pay']);
  expect(matchSenders('the second one', senders)).toEqual({ senders: [], numbers: [2], sure: true });
});

test('is not sure if any part was missed', () => {
  for (const text of ['', '[unk]', 'amazon and [unk]', 'amazon and', 'swiggy', 'flipkart banana']) {
    expect(matchSenders(text, senders).sure).toBe(false);
  }
});
