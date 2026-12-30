import { NativeModule, requireOptionalNativeModule } from 'expo';
import { AppRegistry, PermissionsAndroid, Platform } from 'react-native';

/** Our own native module: modules/wake-word. */
declare class WakeWordModule extends NativeModule<{
  onStopped: (event: { error: string | null }) => void;
  onPopupClosed: () => void;
}> {
  isRunning(): boolean;
  start(): Promise<void>;
  stop(): Promise<void>;
  pause(): Promise<void>;
  resume(): Promise<void>;
  selfTest(): Promise<number>;
  canShowPopup(): boolean;
  openPopupSettings(): Promise<void>;
  openPopup(): Promise<PopupResult>;
  updatePopup(title: string, text: string): Promise<void>;
  openApp(): Promise<void>;
  closePopup(): Promise<void>;
}

/**
 * How opening the popup went. 'ready': it shows, and the phone is unlocked. 'dismissed': closed,
 * or not unlocked in time. 'notAllowed': "Display over other apps" is off. 'blocked': Android
 * didn't open it anyway.
 */
export type PopupResult = 'ready' | 'dismissed' | 'notAllowed' | 'blocked';

const found = requireOptionalNativeModule<WakeWordModule>('HeyMailWakeWord');
// The first build with this module had no popup yet.
const native = typeof found?.openPopup === 'function' ? found : null;

/** True when this app build can listen for "Hey Mail". Older development builds can't. */
export const wakeSupported = native !== null;

let answer: (() => Promise<void>) | null = null;

/** What to do when "Hey Mail" is heard, or null for nothing. */
export function onWake(handler: (() => Promise<void>) | null): void {
  answer = handler;
}

let changes: Promise<unknown> = Promise.resolve();
/** A conversation has the microphone. */
let held = false;

/** Make changes one at a time, in the order they were asked for. */
function inOrder(change: () => Promise<void> | undefined): Promise<void> {
  const next = changes.then(change);
  changes = next.catch(() => undefined);
  return next;
}

/** Free the microphone for a conversation. Does nothing when not listening for "Hey Mail". */
export function pauseWake(): Promise<void> {
  held = true;
  return inOrder(() => native?.pause());
}

/** Go back to listening for "Hey Mail", if that is turned on. */
export function resumeWake(): Promise<void> {
  held = false;
  return inOrder(() => native?.resume());
}

export function isWakeRunning(): boolean {
  return native?.isRunning() ?? false;
}

/** Start listening. Only possible while the app is on screen. */
export function startWake(): Promise<void> {
  return inOrder(() => native?.start());
}

export function stopWake(): Promise<void> {
  return inOrder(() => native?.stop());
}

/** Told when listening ends by itself or from the notification; with an error if something went wrong. */
export function onWakeStopped(handler: (error: string | null) => void): () => void {
  const subscription = native?.addListener('onStopped', ({ error }) => handler(error));
  return () => subscription?.remove();
}

/** Whether "Hey Mail" can be answered while the app is off the screen. */
export function canShowPopup(): boolean {
  return native?.canShowPopup() ?? false;
}

/** Open Android's switch for "Display over other apps". */
export async function openPopupSettings(): Promise<void> {
  await native?.openPopupSettings();
}

/** Show the popup over whatever is on the screen. On a locked phone it asks to unlock, and waits for that. */
export function openPopup(): Promise<PopupResult> {
  return native ? native.openPopup() : Promise.resolve('notAllowed');
}

export function updatePopup(title: string, text: string): void {
  void native?.updatePopup(title, text).catch(() => undefined);
}

/** Bring the app to the front, in place of the popup. */
export async function openApp(): Promise<void> {
  await native?.openApp();
}

/** Does nothing when there is no popup. */
export function closePopup(): void {
  void native?.closePopup().catch(() => undefined);
}

/** Told when the user closes the popup, or locks the phone, while it was ready. */
export function onPopupClosed(handler: () => void): () => void {
  const subscription = native?.addListener('onPopupClosed', handler);
  return () => subscription?.remove();
}

/** Ask to show the "listening" notification. Listening also works without it. */
export async function askForNotifications(): Promise<void> {
  if (Number(Platform.Version) < 33) return;
  await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
}

/** How far this phone's scores are from those in training. Nearly 0 when all is well. */
export function wakeSelfTest(): Promise<number> {
  return native ? native.selfTest() : Promise.resolve(0);
}

if (wakeSupported) {
  // The native service starts this task when it hears "Hey Mail". While it runs, timers
  // keep working even when the app is off the screen.
  AppRegistry.registerHeadlessTask('HeyMailWake', () => async () => {
    try {
      await answer?.();
    } finally {
      // Nobody answered, or the conversation is over: make sure it can be woken again.
      if (!held) await resumeWake().catch(() => undefined);
    }
  });
}
