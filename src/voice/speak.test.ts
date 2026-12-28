import type { Voice } from 'expo-speech';

import { pickOfflineVoice } from './speak';

const voice = (name: string, language: string, quality = 'Default') =>
  ({ identifier: name, name, language, quality }) as Voice;

test('never picks a voice that could send mail text to a server', () => {
  expect(
    pickOfflineVoice([
      voice('en-in-x-ene-network', 'en-IN', 'Enhanced'),
      voice('en-IN-language', 'en-IN', 'Enhanced'),
    ]),
  ).toBeNull();
});

test('prefers Indian English stored on the phone, then any English', () => {
  const us = voice('en-us-x-iol-local', 'en-US', 'Enhanced');
  const indian = voice('en-in-x-ene-local', 'en-IN');
  const hindi = voice('hi-in-x-hia-local', 'hi-IN', 'Enhanced');
  expect(pickOfflineVoice([hindi, us, voice('en-in-x-ene-network', 'en-IN'), indian])).toBe(indian);
  expect(pickOfflineVoice([hindi, us])).toBe(us);
  expect(pickOfflineVoice([hindi])).toBeNull();
});
