// Writes src/voice/vocabulary.json: every word the speech model knows, grouped by sound.
// Run it again after changing the model:  node scripts/make-vocabulary.mjs
import fs from 'node:fs';

import { sound } from '../src/voice/sound.ts';

// The words are stored inside the model's language graph, as an OpenFst symbol table.
const graph = fs.readFileSync('assets/model-en-in/graph/Gr.fst');
let at = graph.indexOf(Buffer.from([0x74, 0xfb, 0xb2, 0x7e]));
if (at < 0) throw new Error('No word list found in the model.');
const text = () => {
  const length = graph.readInt32LE(at);
  at += 4 + length;
  return graph.toString('utf8', at - length, at);
};
at += 4;
text(); // the table's name
const size = Number(graph.readBigInt64LE(at + 8));
at += 16;
const bySound = new Map();
for (let i = 0; i < size; i++) {
  const word = text();
  at += 8; // its number
  if (!/^[a-z']+$/.test(word)) continue;
  const key = sound(word);
  bySound.set(key, [...(bySound.get(key) ?? []), word]);
}
const lines = [...bySound].map(([key, words]) => (words.length === 1 && words[0] === key ? key : [key, ...words].join(' ')));
fs.writeFileSync('src/voice/vocabulary.json', `${JSON.stringify(lines.join('\n'))}\n`);
console.log(`${size} words, ${bySound.size} sounds`);
