import { NativeModule, requireOptionalNativeModule } from 'expo';
import { PermissionsAndroid } from 'react-native';

import type { Heard } from './understand';

/** What the phone's own speech engine can do now. */
export type EngineStatus = {
  state: 'ready' | 'downloading' | 'downloadable' | 'missing';
  /** The language it listens in, like "en-IN". */
  language: string | null;
  /** A better language the phone could download. */
  downloadable: string | null;
};

/** Our own native module, in modules/wake-word. */
declare class PhoneSpeechModule extends NativeModule<{
  onPartial: (event: { text: string }) => void;
  onDownload: (event: { percent: number }) => void;
}> {
  status(): Promise<EngineStatus>;
  download(language: string): Promise<boolean>;
  listen(language: string, hints: string[]): Promise<string[]>;
  finish(): void;
}

/**
 * The phone's own offline speech engine, which understands free speech. Where it's missing
 * or fails, Vosk is the backup, for fixed phrases only. Older builds have just Vosk.
 */
const phone = requireOptionalNativeModule<PhoneSpeechModule>('HeyMailPhoneSpeech');

/** Vosk's small Indian English model: its folder in the app. */
const MODEL = 'model-en-in';

/** Give up if nothing is heard for this long... */
const SILENCE_MS = 6000;
/** ...or the user is still going after this long. */
const MAX_MS = 15000;

// Loaded on first use: importing react-native-vosk throws in builds without its
// native module (see ./native).
// eslint-disable-next-line @typescript-eslint/no-require-imports
const loadVosk = () => require('react-native-vosk') as typeof import('react-native-vosk');

let voskReady: Promise<void> | null = null;
/** The language to use the phone's engine in, or null for Vosk. Looked up again after `releaseListening`. */
let engine: Promise<string | null> | null = null;

/** Load Vosk's model into memory. The first time ever, it's also unpacked, which takes longer. */
function prepareVosk(): Promise<void> {
  voskReady ??= loadVosk()
    .loadModel(MODEL)
    .then(
      () => undefined,
      () => {
        voskReady = null;
        throw new Error("The speech model couldn't be loaded. It may be missing from this app build.");
      },
    );
  return voskReady;
}

/** Null if this build can't use the phone's speech engine. */
export async function engineStatus(): Promise<EngineStatus | null> {
  return phone ? phone.status() : null;
}

/** Let the phone download a language for its engine. False if it does so later, by itself. */
export async function downloadLanguage(language: string, onProgress: (percent: number) => void): Promise<boolean> {
  if (!phone) return false;
  const subscription = phone.addListener('onDownload', ({ percent }) => onProgress(percent));
  try {
    return await phone.download(language);
  } finally {
    subscription.remove();
    engine = null;
  }
}

/** Choose the engine, and get it ready to listen. */
export async function prepareListening(): Promise<void> {
  engine ??= engineStatus().then(
    (status) => (status?.state === 'ready' ? status.language : null),
    () => null,
  );
  if ((await engine) === null) await prepareVosk();
}

/** Free the speech model's memory, e.g. when the app leaves the screen. */
export async function releaseListening(): Promise<void> {
  engine = null;
  if (!voskReady) return;
  voskReady = null;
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
  heard: Promise<Heard | null>;
  /** Stop now and use what has been heard so far. */
  finish: () => void;
};

/**
 * Listen until the speaker pauses. The phone's engine hears any words, and `hints` are ones to
 * expect. Vosk only hears `phrases`.
 */
export async function listen(phrases: string[], hints: string[], onPartial: (text: string) => void): Promise<Listening> {
  await prepareListening();
  const language = await engine;
  return phone && language
    ? listenFreely(phone, language, phrases, hints, onPartial)
    : listenForPhrases(phrases, onPartial);
}

function listenFreely(
  native: PhoneSpeechModule,
  language: string,
  phrases: string[],
  hints: string[],
  onPartial: (text: string) => void,
): Listening {
  let finished = false;
  let backup: Listening | null = null;
  const finish = () => {
    finished = true;
    if (backup) backup.finish();
    else native.finish();
  };
  let silence = setTimeout(finish, SILENCE_MS);
  const limit = setTimeout(finish, MAX_MS);
  const subscription = native.addListener('onPartial', ({ text }) => {
    clearTimeout(silence);
    silence = setTimeout(finish, SILENCE_MS);
    onPartial(text);
  });
  const release = () => {
    clearTimeout(silence);
    clearTimeout(limit);
    subscription.remove();
  };

  const heard = native.listen(language, hints).then(
    (said) => {
      release();
      return said.length > 0 ? { said, free: true } : null;
    },
    async (error: unknown) => {
      release();
      console.warn(`Listening with Vosk instead: ${error instanceof Error ? error.message : String(error)}`);
      engine = Promise.resolve(null);
      await prepareVosk();
      if (finished) return null;
      backup = await listenForPhrases(phrases, onPartial);
      if (finished) backup.finish();
      return backup.heard;
    },
  );
  return { heard, finish };
}

/** The backup, with react-native-vosk. */
async function listenForPhrases(phrases: string[], onPartial: (text: string) => void): Promise<Listening> {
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
  return { heard: heard.then((text) => (text ? { said: [text], free: false } : null)), finish };
}
