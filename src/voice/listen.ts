import { PermissionsAndroid } from 'react-native';

/** The speech model's folder in the app: Vosk's small Indian English model. */
const MODEL = 'model-en-in';

/** Give up if nothing is heard for this long... */
const SILENCE_MS = 6000;
/** ...or the user is still going after this long. */
const MAX_MS = 15000;

// Loaded on first use: importing react-native-vosk throws in builds without its
// native module (see ./native).
// eslint-disable-next-line @typescript-eslint/no-require-imports
const loadVosk = () => require('react-native-vosk') as typeof import('react-native-vosk');

let ready: Promise<void> | null = null;

/** Load the speech model into memory. The first time ever, it's also unpacked, which takes longer. */
export function prepareListening(): Promise<void> {
  ready ??= (async () => {
    await loadVosk().loadModel(MODEL);
  })().catch(() => {
    ready = null;
    throw new Error("The speech model couldn't be loaded. It may be missing from this app build.");
  });
  return ready;
}

/** Free the speech model's memory, e.g. when the app leaves the screen. */
export async function releaseListening(): Promise<void> {
  if (!ready) return;
  ready = null;
  loadVosk().unload();
}

/** Ask to use the microphone. Audio is only ever processed on the phone. */
export async function askForMicrophone(): Promise<boolean> {
  const permission = PermissionsAndroid.PERMISSIONS.RECORD_AUDIO;
  if (await PermissionsAndroid.check(permission)) return true;
  return (await PermissionsAndroid.request(permission)) === PermissionsAndroid.RESULTS.GRANTED;
}

export type Listening = {
  /** What was said, or null if nothing was. */
  heard: Promise<string | null>;
  /** Stop now and use what has been heard so far. */
  finish: () => void;
};

/** Listen for one of `phrases`, until the speaker pauses. */
export async function listen(phrases: string[], onPartial: (text: string) => void): Promise<Listening> {
  await prepareListening();
  const vosk = loadVosk();
  vosk.stop(); // in case an earlier session never ended

  let settle!: (text: string | null) => void;
  let fail!: (error: Error) => void;
  const heard = new Promise<string | null>((resolve, reject) => {
    settle = resolve;
    fail = reject;
  });

  let latest: string | null = null;
  let over = false;
  const end = (then: () => void) => {
    if (over) return;
    over = true;
    clearTimeout(silence);
    clearTimeout(limit);
    for (const subscription of subscriptions) subscription.remove();
    vosk.stop();
    then();
  };
  const finish = () => end(() => settle(latest));

  let silence = setTimeout(finish, SILENCE_MS);
  const limit = setTimeout(finish, MAX_MS);
  const subscriptions = [
    vosk.onPartialResult((text) => {
      if (text !== latest) {
        clearTimeout(silence);
        silence = setTimeout(finish, SILENCE_MS);
      }
      latest = text;
      onPartial(text);
    }),
    vosk.onResult((text) => end(() => settle(text))),
    vosk.onError((error) => end(() => fail(new Error(`The microphone stopped working: ${String(error)}`)))),
  ];

  try {
    await vosk.start({ grammar: phrases });
  } catch {
    end(() => undefined);
    throw new Error("Couldn't start listening. Another app may be using the microphone.");
  }
  return { heard, finish };
}
