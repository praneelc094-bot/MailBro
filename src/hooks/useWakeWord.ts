import Storage from 'expo-sqlite/kv-store';
import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { askForMicrophone } from '../voice/listen';
import {
  askForNotifications,
  canShowPopup,
  isWakeRunning,
  onWakeStopped,
  openPopupSettings,
  startWake,
  stopWake,
  wakeSelfTest,
  wakeSupported,
} from '../voice/wake';

const SETTING = 'wakeWord';

function wanted(): boolean {
  return wakeSupported && Storage.getItemSync(SETTING) === 'on';
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The "Hey Mail" switch. Off until turned on, and remembered for the next start. */
export function useWakeWord() {
  const [on, setOn] = useState(wanted);
  const [error, setError] = useState<string | null>(null);
  /** Android's "Display over other apps", which the popup needs. */
  const [popupAllowed, setPopupAllowed] = useState(canShowPopup);

  const remember = useCallback((value: boolean) => {
    Storage.setItemSync(SETTING, value ? 'on' : 'off');
    setOn(value);
  }, []);

  const turnOff = useCallback(
    (reason: string | null = null) => {
      remember(false);
      setError(reason);
      void stopWake().catch(() => undefined);
    },
    [remember],
  );

  // Android only lets it start while the app is on screen: at launch, or on coming back.
  useEffect(() => {
    if (!wakeSupported) return;
    const startIfWanted = () => {
      if (AppState.currentState === 'active') setPopupAllowed(canShowPopup());
      if (!wanted() || AppState.currentState !== 'active' || isWakeRunning()) return;
      startWake().catch((e: unknown) => turnOff(describe(e)));
    };
    startIfWanted();
    const appState = AppState.addEventListener('change', startIfWanted);
    const unsubscribe = onWakeStopped((reason) => turnOff(reason));
    return () => {
      appState.remove();
      unsubscribe();
    };
  }, [turnOff]);

  const turnOn = useCallback(async () => {
    setError(null);
    try {
      if (!(await askForMicrophone())) {
        setError("Allow the microphone for Hey Mail in Android's app settings first.");
        return;
      }
      await askForNotifications().catch(() => undefined);
      await startWake();
      remember(true);
      if (__DEV__) {
        const off = await wakeSelfTest();
        console.log(`Hey Mail self-test: scores differ by at most ${off.toFixed(4)} from training`);
      }
    } catch (e) {
      turnOff(describe(e));
    }
  }, [remember, turnOff]);

  const toggle = useCallback((value: boolean) => (value ? void turnOn() : turnOff()), [turnOn, turnOff]);

  const allowPopup = useCallback(() => {
    openPopupSettings().catch((e: unknown) => setError(describe(e)));
  }, []);

  return { on, error, popupAllowed, toggle, allowPopup };
}
