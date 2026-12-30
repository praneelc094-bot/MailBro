import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { downloadLanguage, engineStatus, type EngineStatus } from '../voice/listen';

/** The phone's own speech engine: whether it can be used, and downloading its language. */
export function useSpeechEngine() {
  /** Null while unknown, and in builds that can't use the engine. */
  const [status, setStatus] = useState<EngineStatus | null>(null);
  /** While downloading, in percent. */
  const [progress, setProgress] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const check = useCallback(() => {
    engineStatus()
      .then(setStatus)
      .catch(() => undefined);
  }, []);

  // The language can also be added or removed in Android's settings.
  useEffect(() => {
    check();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') check();
    });
    return () => subscription.remove();
  }, [check]);

  const download = useCallback(
    async (language: string) => {
      setMessage(null);
      setProgress(0);
      try {
        const done = await downloadLanguage(language, setProgress);
        if (!done) setMessage('Your phone will download it by itself soon. Keep it on Wi-Fi.');
      } catch (error) {
        setMessage(error instanceof Error ? error.message : String(error));
      }
      setProgress(null);
      check();
    },
    [check],
  );

  return { status, progress, message, download };
}
