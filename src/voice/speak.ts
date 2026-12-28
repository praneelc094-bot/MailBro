import type { Voice } from 'expo-speech';

// Loaded on first use, so builds without the native module never touch it (see ./native).
// eslint-disable-next-line @typescript-eslint/no-require-imports
const loadSpeech = () => require('expo-speech') as typeof import('expo-speech');

/**
 * The voice to read with: one stored on the phone, Indian English if there is one.
 * Android also offers "network" voices, which send the text to a server to be
 * spoken. Mail must never leave the phone, so those are never used, nor are
 * "...-language" entries, which let Android choose and may pick a network voice.
 */
export function pickOfflineVoice(voices: Voice[]): Voice | null {
  const score = (v: Voice) =>
    (/^eng?[-_]in/i.test(v.language) ? 4 : 0) + (/local/i.test(v.name) ? 2 : 0) + (v.quality === 'Enhanced' ? 1 : 0);
  return (
    voices
      .filter((v) => /^eng?(?:[-_]|$)/i.test(v.language) && !/network|-language$/i.test(v.name))
      .sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name))[0] ?? null
  );
}

let chosen: Promise<Voice> | null = null;

function offlineVoice(): Promise<Voice> {
  chosen ??= (async () => {
    const voice = pickOfflineVoice(await loadSpeech().getAvailableVoicesAsync());
    if (!voice) {
      throw new Error("This phone has no offline English voice. Add one in Android's Text-to-speech settings.");
    }
    return voice;
  })().catch((error: unknown) => {
    chosen = null; // look again next time: the user may have added one
    throw error;
  });
  return chosen;
}

/** Read one line aloud. Resolves when it's finished or was stopped. */
export async function speak(text: string): Promise<void> {
  const Speech = loadSpeech();
  const voice = await offlineVoice();
  await new Promise<void>((resolve, reject) => {
    Speech.speak(text, {
      voice: voice.identifier,
      onDone: () => resolve(),
      onStopped: () => resolve(),
      onError: () => reject(new Error("The phone's voice couldn't read that out.")),
    });
  });
}

export async function stopSpeaking(): Promise<void> {
  await loadSpeech().stop();
}
