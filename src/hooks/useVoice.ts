import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { answer, type Inbox, type Position } from '../voice/answers';
import { COMMAND_PHRASES, parseCommand } from '../voice/commands';
import { askForMicrophone, listen, releaseListening, type Listening } from '../voice/listen';
import { speak, stopSpeaking } from '../voice/speak';

export type VoicePhase = 'idle' | 'preparing' | 'listening' | 'speaking';

/**
 * Push-to-talk: tap, say a command, hear the answer. Everything runs on the phone.
 * It only reads mail out; it can't change any.
 */
export function useVoice(inbox: Inbox) {
  const [phase, setPhase] = useState<VoicePhase>('idle');
  /** What is being heard or said, or what went wrong. */
  const [caption, setCaption] = useState<string | null>(null);

  const inboxRef = useRef(inbox);
  useEffect(() => {
    inboxRef.current = inbox;
  }, [inbox]);
  const position = useRef<Position | null>(null);
  const listening = useRef<Listening | null>(null);
  /** The latest attempt to open the microphone. The next one waits for it, so they never overlap. */
  const opening = useRef<Promise<unknown>>(Promise.resolve());
  /** Goes up whenever a turn starts or is cancelled; a turn that isn't the latest stops itself. */
  const turn = useRef(0);

  const cancel = useCallback(() => {
    turn.current++;
    listening.current?.finish();
    listening.current = null;
    void stopSpeaking().catch(() => undefined);
    setPhase('idle');
    setCaption(null);
  }, []);

  // Never listen or talk from the background, and give the memory back.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') return;
      if (turn.current > 0) cancel();
      void releaseListening().catch(() => undefined);
    });
    return () => subscription.remove();
  }, [cancel]);

  const start = useCallback(async () => {
    // Asked before the turn begins: Android's dialog briefly takes the app off the screen.
    if (!(await askForMicrophone().catch(() => false))) {
      setCaption("Allow the microphone for Hey Mail in Android's app settings to use voice.");
      return;
    }
    const mine = ++turn.current;
    const current = () => turn.current === mine;
    try {
      setCaption(null);
      setPhase('preparing');
      const previous = opening.current;
      const opened = (async () => {
        await previous.catch(() => undefined);
        if (!current()) return null;
        const session = await listen(COMMAND_PHRASES, (text) => {
          if (current()) setCaption(text.replace(/\[unk\]/g, '…'));
        });
        if (current()) return session;
        session.finish();
        return null;
      })();
      opening.current = opened;
      const session = await opened;
      if (!session || !current()) {
        session?.finish();
        return;
      }
      listening.current = session;
      setPhase('listening');
      const heard = await session.heard;
      if (!current()) return;
      listening.current = null;

      if (heard === null) {
        setPhase('idle');
        setCaption("I didn't hear anything. Tap the mic and try again.");
        return;
      }
      const reply = answer(parseCommand(heard), inboxRef.current, position.current);
      position.current = reply.position;
      setPhase('speaking');
      for (const line of reply.lines) {
        setCaption(line);
        await speak(line);
        // Stopped, or cancelled while the voice was still loading.
        if (!current()) return;
      }
      setPhase('idle');
      setCaption(null);
    } catch (error) {
      if (!current()) return;
      listening.current = null;
      setPhase('idle');
      setCaption(error instanceof Error ? error.message : String(error));
    }
  }, []);

  /** The mic button: start, finish speaking early, or interrupt the answer. */
  const tap = useCallback(() => {
    if (phase === 'idle') void start();
    else if (phase === 'listening') listening.current?.finish();
    else cancel();
  }, [phase, start, cancel]);

  return { phase, caption, tap };
}
