import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import type { ActionKind, MailSummary } from '../mail/types';
import {
  hintFor,
  NEW_TALK,
  phrasesFor,
  respond,
  resume,
  settle,
  type Effect,
  type Inbox,
  type Talk,
} from '../voice/conversation';
import { askForMicrophone, listen, releaseListening, type Listening } from '../voice/listen';
import { speak, stopSpeaking } from '../voice/speak';

export type VoicePhase = 'idle' | 'preparing' | 'listening' | 'speaking';

export type VoiceActions = {
  perform: (kind: ActionKind, mails: MailSummary[]) => Promise<boolean>;
  undoNewest: () => Promise<MailSummary[] | null>;
};

const KEEP_AWAKE = 'voice';

/**
 * A spoken conversation: tap once, then talk back and forth until "stop" or
 * silence. Everything runs on the phone. Mail is only changed after its question
 * was answered with a clear "yes" (see ../voice/conversation).
 */
export function useVoice(inbox: Inbox, actions: VoiceActions) {
  const [phase, setPhase] = useState<VoicePhase>('idle');
  /** What is being heard or said, or what went wrong. */
  const [caption, setCaption] = useState<string | null>(null);
  /** Waiting for a yes or no. */
  const [asking, setAsking] = useState(false);

  const latest = useRef({ inbox, actions });
  useEffect(() => {
    latest.current = { inbox, actions };
  }, [inbox, actions]);
  const talk = useRef<Talk>(NEW_TALK);
  const listening = useRef<Listening | null>(null);
  /** The latest attempt to open the microphone. The next one waits for it, so they never overlap. */
  const opening = useRef<Promise<unknown>>(Promise.resolve());
  /** Goes up whenever a conversation starts or ends; one that isn't the latest stops itself. */
  const turn = useRef(0);
  const tapped = useRef(false);

  const finish = useCallback((message: string | null = null) => {
    turn.current++;
    listening.current?.finish();
    listening.current = null;
    setPhase('idle');
    setAsking(false);
    setCaption(message);
    void deactivateKeepAwake(KEEP_AWAKE).catch(() => undefined);
  }, []);

  const cancel = useCallback(
    (message: string | null = null) => {
      finish(message);
      void stopSpeaking().catch(() => undefined);
    },
    [finish],
  );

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
    // Asked before the conversation begins: Android's dialog briefly takes the app off the screen.
    if (!(await askForMicrophone().catch(() => false))) {
      setCaption("Allow the microphone for Hey Mail in Android's app settings to use voice.");
      return;
    }
    const mine = ++turn.current;
    const current = () => turn.current === mine;

    /** One go at listening. Null if the conversation ended meanwhile. */
    const hear = async (): Promise<{ heard: string | null } | null> => {
      const previous = opening.current;
      const opened = (async () => {
        await previous.catch(() => undefined);
        if (!current()) return null;
        const session = await listen(phrasesFor(talk.current, latest.current.inbox), (text) => {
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
        return null;
      }
      listening.current = session;
      setCaption(hintFor(talk.current));
      setPhase('listening');
      const heard = await session.heard;
      if (!current()) return null;
      listening.current = null;
      return { heard };
    };

    const carryOut = (effect: Effect): Promise<MailSummary[] | null> => {
      if (effect.kind === 'undo') return latest.current.actions.undoNewest();
      const { action, mails } = effect.question;
      return latest.current.actions.perform(action, mails).then((ok) => (ok ? mails : null));
    };

    try {
      void activateKeepAwakeAsync(KEEP_AWAKE).catch(() => undefined);
      setCaption(null);
      talk.current = resume(talk.current);
      for (let first = true; ; first = false) {
        setPhase('preparing');
        setAsking(talk.current.question !== null);
        tapped.current = false;
        const result = await hear();
        if (!result) return;
        const { heard } = result;
        // From here a tap can no longer promise that nothing changes.
        setAsking(false);
        setPhase('speaking');
        if (heard === null && (first || tapped.current)) {
          finish(tapped.current ? null : "I didn't hear anything. Tap the mic and try again.");
          return;
        }

        let reply = respond(heard, talk.current, latest.current.inbox);
        talk.current = reply.talk;
        if (reply.effect) {
          const changed = await carryOut(reply.effect);
          reply = settle(reply.effect, changed, talk.current, latest.current.inbox);
          talk.current = reply.talk;
          if (!current()) return;
        }
        for (const line of reply.lines) {
          setCaption(line);
          await speak(line);
          // Stopped, or cancelled while the voice was still loading.
          if (!current()) return;
        }
        if (reply.end) {
          finish();
          return;
        }
      }
    } catch (error) {
      if (current()) finish(error instanceof Error ? error.message : String(error));
    }
  }, [finish]);

  /**
   * The mic button: start talking, or finish speaking early. While Hey Mail talks it
   * ends the conversation; during a yes-or-no question it always means no.
   */
  const tap = useCallback(() => {
    if (phase === 'idle') {
      void start();
    } else if (phase === 'listening' && !asking) {
      tapped.current = true;
      listening.current?.finish();
    } else {
      cancel(asking ? 'Cancelled. Nothing changed.' : null);
    }
  }, [phase, asking, start, cancel]);

  return { phase, caption, asking, tap };
}
