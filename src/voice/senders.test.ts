import { BY_HAND, isKnown, waysToHear } from './names';
import { matchSenders, restoreNames, senderPhrases } from './senders';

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
  expect(senderPhrases(senders)).toEqual(['amazon', 'amazon pay', 'flip cart', 'hindu', 'yes bank', 'yes']);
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

const HARD =
  'Flipkart Swiggy Zomato Myntra LinkedIn GitHub Netflix Paytm PhonePe HDFC ICICI SBI Kotak Naukri Internshala Unstop Coursera Udemy NPTEL IRCTC MakeMyTrip Hostinger Canva AWS LeetCode GeeksforGeeks Zerodha CRED Priya Pooja Neha Rohit Anjali Aditya'.split(
    ' ',
  );

test('names the speech model does not know are heard as words it does', () => {
  const list = HARD.map((name) => ({ name, address: `${name}@x.in`, count: 1 }));
  for (const sender of list) {
    const phrases = senderPhrases([sender]);
    expect(phrases).not.toEqual([]);
    for (const phrase of phrases) {
      expect(phrase.split(' ').filter((w) => !isKnown(w))).toEqual([]);
      const heard = restoreNames(`what's in the mail from ${phrase}`, list);
      expect(heard).toBe(`what's in the mail from ${sender.name.toLowerCase()}`);
      expect(matchSenders(sender.name.toLowerCase(), list).senders).toEqual([sender]);
    }
  }
  expect(Object.values(BY_HAND).flat().filter((way) => !way.split(' ').every(isKnown))).toEqual([]);
  expect(waysToHear('amazon')).toEqual(['amazon']);
});

test('a name that sounds like another sender does not take its place', () => {
  const both = ['Zomato', 'Tomato'].map((name) => ({ name, address: name, count: 1 }));
  expect(restoreNames('delete tomato', both)).toBe('delete tomato');
  expect(restoreNames('delete zoe motto', both)).toBe('delete zomato');
});
