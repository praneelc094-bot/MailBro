import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import type { Request } from '../ai/commandPrompt';
import { countSenders } from '../mail/grouping';
import type { ActionKind, MailCategory, MailSummary } from '../mail/types';
import {
  hintFor,
  hintsFor,
  NEW_TALK,
  phrasesFor,
  respond,
  resume,
  settle,
  withNames,
  type Effect,
  type Inbox,
  type Meant,
  type Talk,
} from '../voice/conversation';
import { askForMicrophone, listen, prepareListening, releaseListening, type Listening } from '../voice/listen';
import { speak, stopSpeaking } from '../voice/speak';
import { decide, toCommand, type Heard } from '../voice/understand';
import {
  closePopup,
  onPopupClosed,
  onWake,
  openApp,
  openPopup,
  pauseWake,
  resumeWake,
  updatePopup,
} from '../voice/wake';

export type VoicePhase = 'idle' | 'preparing' | 'listening' | 'speaking';

export type VoiceActions = {
  perform: (kind: ActionKind, mails: MailSummary[]) => Promise<boolean>;
  undoNewest: () => Promise<MailSummary[] | null>;
  refresh: () => Promise<void>;
  addRule: (match: string, category: MailCategory) => Promise<void>;
  turnWakeOff: () => void;
  /** Ask the on-device model what was meant. Null if there is no model. */
  interpret: ((said: string, perhaps: string, senders: string[]) => Promise<Request | null>) | null;
};

const KEEP_AWAKE = 'voice';
const POPUP_HINT = 'Try “what’s new” or “sort my mail”.';
const POPUP_BLOCKED =
  'I heard “Hey Mail”, but this phone blocked my popup. Open Android\'s settings for this app and allow it to open windows in the background and to show on the lock screen.';
/** After "Hey Mail", wait at most this long for new mail before answering about what's there. */
const REFRESH_MS = 2500;
/** Time for freshly fetched mail to reach the screen, and with it this hook. */
const SETTLE_MS = 50;
/** Longer than this and saying it again is quicker. */
const INTERPRET_MS = 25_000;

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * A spoken conversation: tap once or say "Hey Mail", then talk back and forth until
 * "stop" or silence. Everything runs on the phone. Mail is only changed after its question
 * was answered with a clear "yes" (see ../voice/conversation).
 *
 * Called while the app is off the screen, it listens through a popup, and says nothing until
 * the phone is unlocked and it understood a command. Then it opens the app and answers there.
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
  /** Where the conversation going on now takes place: 'opening' is on the way from the popup to the app. */
  const busy = useRef<'app' | 'popup' | 'opening' | null>(null);

  const finish = useCallback((message: string | null = null) => {
    turn.current++;
    busy.current = null;
    listening.current?.finish();
    listening.current = null;
    closePopup();
    setPhase('idle');
    setAsking(false);
    setCaption(message);
    void deactivateKeepAwake(KEEP_AWAKE).catch(() => undefined);
    // Off the screen, give the memory back. Then listen for "Hey Mail" again, if that's on.
    if (AppState.currentState !== 'active') void releaseListening().catch(() => undefined);
    void resumeWake().catch(() => undefined);
  }, []);

  const cancel = useCallback(
    (message: string | null = null) => {
      finish(message);
      void stopSpeaking().catch(() => undefined);
    },
    [finish],
  );

  // Never listen or talk from the background, except through the popup. Give the memory back.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        if (busy.current === 'opening') busy.current = 'app';
        return;
      }
      if (busy.current === 'popup' || busy.current === 'opening') return;
      if (busy.current) cancel();
      void releaseListening().catch(() => undefined);
    });
    return () => subscription.remove();
  }, [cancel]);

  useEffect(
    () =>
      onPopupClosed(() => {
        if (busy.current === 'popup') cancel();
      }),
    [cancel],
  );

  const start = useCallback(async (how: 'tapped' | 'woken') => {
    if (busy.current) return;
    // Asked before the conversation begins: Android's dialog briefly takes the app off the screen.
    if (!(await askForMicrophone().catch(() => false))) {
      setCaption("Allow the microphone for Hey Mail in Android's app settings to use voice.");
      return;
    }
    if (busy.current) return; // called twice while the dialog was open
    let popup = how === 'woken' && AppState.currentState !== 'active';
    let popupHint = POPUP_HINT;
    busy.current = popup ? 'popup' : 'app';
    const mine = ++turn.current;
    const current = () => turn.current === mine;

    /** One go at listening. Null if the conversation ended meanwhile. */
    const hear = async (): Promise<{ heard: Heard | null } | null> => {
      const previous = opening.current;
      const opened = (async () => {
        await previous.catch(() => undefined);
        if (!current()) return null;
        const { inbox } = latest.current;
        const session = await listen(phrasesFor(talk.current, inbox), hintsFor(talk.current, inbox), (text) => {
          if (!current()) return;
          const shown = withNames(text, latest.current.inbox).replace(/\[unk\]/g, '…');
          setCaption(shown);
          if (popup) updatePopup('Listening…', shown);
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
      if (popup) updatePopup('Listening…', popupHint);
      setPhase('listening');
      const heard = await session.heard;
      if (!current()) return null;
      listening.current = null;
      return { heard };
    };

    const carryOut = async (effect: Effect): Promise<MailSummary[] | null> => {
      const { actions } = latest.current;
      switch (effect.kind) {
        case 'undo':
          return actions.undoNewest();
        case 'act': {
          const { action, mails } = effect.question;
          return (await actions.perform(action, mails)) ? mails : null;
        }
        case 'rule':
          try {
            for (const address of effect.addresses) await actions.addRule(address, effect.category);
            return [];
          } catch {
            return null;
          }
        case 'refresh':
          await actions.refresh();
          await wait(SETTLE_MS);
          return [];
        case 'wakeOff':
          actions.turnWakeOff();
          return [];
      }
    };

    /** On to the app itself, from the popup. False if the conversation was stopped meanwhile. */
    const enterApp = async (): Promise<boolean> => {
      if (popup) {
        popup = false;
        busy.current = 'opening';
        await openApp();
        if (!current()) return false;
        void activateKeepAwakeAsync(KEEP_AWAKE).catch(() => undefined);
      }
      return true;
    };

    /** Work out what was meant: by the rules if possible, otherwise by the model. Null if stopped meanwhile. */
    const understand = async (heard: Heard): Promise<string | Meant | null> => {
      if (talk.current.question) return heard.said[0];
      const senders = countSenders(latest.current.inbox.groups.flatMap((g) => g.mails));
      const { say: plain, ask } = decide(heard, senders, latest.current.inbox.accounts);
      const { interpret } = latest.current.actions;
      if (ask === null || !interpret) return plain;
      if (!(await enterApp())) return null;
      setPhase('preparing');
      setCaption(`“${ask.said}” One moment…`);
      const request = await Promise.race([
        interpret(ask.said, ask.perhaps, senders.map((s) => s.name)).catch(() => null),
        wait(INTERPRET_MS).then(() => null),
      ]);
      if (!current()) return null;
      setPhase('speaking');
      return request ? { ...toCommand(request, ask.said, Date.now()), where: ask.where } : plain;
    };

    /** Read these out. False if the conversation was stopped meanwhile. */
    const say = async (lines: string[]): Promise<boolean> => {
      for (const line of lines) {
        setCaption(line);
        await speak(line);
        // Stopped, or cancelled while the voice was still loading.
        if (!current()) return false;
      }
      return true;
    };

    try {
      void activateKeepAwakeAsync(KEEP_AWAKE).catch(() => undefined);
      setCaption(null);
      setPhase('preparing');
      talk.current = resume(talk.current);
      await pauseWake();
      if (!current()) return;
      let refreshed: Promise<unknown> = Promise.resolve();
      if (how === 'woken') {
        refreshed = Promise.race([
          latest.current.actions.refresh().then(() => wait(SETTLE_MS)).catch(() => undefined),
          wait(REFRESH_MS),
        ]);
      }
      if (popup) {
        // Load the speech model while the phone is being unlocked. A failure shows up in `hear`.
        void prepareListening().catch(() => undefined);
        const opened = await openPopup();
        if (!current()) return;
        if (opened !== 'ready') {
          finish(opened === 'blocked' ? POPUP_BLOCKED : null);
          return;
        }
      }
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
          finish(tapped.current || popup ? null : "I didn't hear anything. Tap the mic and try again.");
          return;
        }

        await refreshed;
        if (!current()) return;
        const meant = heard && (await understand(heard));
        if (!current()) return;
        let reply = respond(meant, talk.current, latest.current.inbox);
        talk.current = reply.talk;
        if (popup) {
          if (reply.end) {
            finish();
            return;
          }
          if (reply.talk.misses > 0) {
            popupHint = `Sorry, I didn't catch that. ${POPUP_HINT}`;
            continue;
          }
          if (!(await enterApp())) return;
        }
        if (reply.effect) {
          const changed = await carryOut(reply.effect);
          reply = settle(reply.effect, changed, talk.current, latest.current.inbox);
          talk.current = reply.talk;
          if (!current()) return;
        }
        if (!(await say(reply.lines))) return;
        if (reply.end) {
          finish();
          return;
        }
      }
    } catch (error) {
      if (current()) finish(error instanceof Error ? error.message : String(error));
    }
  }, [finish]);

  useEffect(() => {
    onWake(() => start('woken'));
    return () => onWake(null);
  }, [start]);

  /**
   * The mic button: start talking, or finish speaking early. While Hey Mail talks it
   * ends the conversation; during a yes-or-no question it always means no.
   */
  const tap = useCallback(() => {
    if (phase === 'idle') {
      void start('tapped');
    } else if (phase === 'listening' && !asking) {
      tapped.current = true;
      listening.current?.finish();
    } else {
      cancel(asking ? 'Cancelled. Nothing changed.' : null);
    }
  }, [phase, asking, start, cancel]);

  return { phase, caption, asking, tap };
}
