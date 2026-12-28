import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { findModel, importModel, removeModel, type ModelInfo } from '../ai/modelFile';
import { summariesSupported } from '../ai/native';
import { releaseModel, summarize, SummaryInterrupted } from '../ai/summarizer';
import { loadSummaries, saveSummary } from '../ai/summaryStore';
import { getMailText } from '../mail/mailText';
import { mailKey, type MailSummary } from '../mail/types';

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * One-line summaries from the on-device model. Works through `mails` in order,
 * one at a time, only while the app is open, and remembers results in SQLite.
 */
export function useSummaries(mails: MailSummary[]) {
  const [model, setModel] = useState<ModelInfo | null>(null);
  // Nothing to check on a build without the native code.
  const [checking, setChecking] = useState(summariesSupported);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summaries, setSummaries] = useState<Map<string, string>>(() => new Map());
  const [working, setWorking] = useState(false);
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');

  // The loop reads the latest values through refs, so it keeps up with a changing list.
  const mailsRef = useRef(mails);
  const modelRef = useRef(model);
  const summariesRef = useRef(summaries);
  const skipped = useRef(new Set<string>());
  const running = useRef(false);
  const paused = useRef(false);
  useEffect(() => {
    mailsRef.current = mails;
  }, [mails]);
  useEffect(() => {
    modelRef.current = model;
  }, [model]);

  // Saved summaries and the installed model, on start.
  useEffect(() => {
    if (!summariesSupported) return;
    (async () => {
      const [saved, installed] = await Promise.all([
        loadSummaries().catch(() => new Map<string, string>()),
        findModel().catch(() => null),
      ]);
      summariesRef.current = saved;
      setSummaries(saved);
      setModel(installed);
      setChecking(false);
    })();
  }, []);

  // Free the model's memory whenever the app leaves the screen.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      setAppActive(state === 'active');
      if (state !== 'active') void releaseModel();
    });
    return () => subscription.remove();
  }, []);

  const run = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    setWorking(true);
    try {
      for (;;) {
        const current = modelRef.current;
        if (!current || paused.current || AppState.currentState !== 'active') break;
        const next = mailsRef.current.find((m) => {
          const key = mailKey(m);
          return !summariesRef.current.has(key) && !skipped.current.has(key);
        });
        if (!next) break;
        const key = mailKey(next);

        // The full text gives better summaries; offline, the preview has to do.
        let text = next.snippet;
        try {
          text = (await getMailText(next)) || next.snippet;
        } catch {
          // keep the snippet
        }

        let summary: string | null;
        try {
          summary = await summarize(current.uri, next, text);
        } catch (e) {
          // The app left the screen or the model was removed; the checks above decide
          // whether to carry on, and this mail is done again later.
          if (e instanceof SummaryInterrupted) continue;
          // The model itself failed (bad file, not enough memory): stop rather than
          // fail on every mail. "Try again" clears this.
          setError(`Summaries stopped: ${message(e)}`);
          break;
        }

        if (!summary) {
          skipped.current.add(key);
          continue;
        }
        summariesRef.current = new Map(summariesRef.current).set(key, summary);
        setSummaries(summariesRef.current);
        await saveSummary(next, summary, current.name).catch(() => undefined);
      }
    } finally {
      running.current = false;
      setWorking(false);
    }
  }, []);

  // Start (or continue) whenever there's a model, the app is open, and mail to do.
  useEffect(() => {
    if (model && appActive && !error && !importing) void run();
  }, [model, appActive, error, importing, mails, run]);

  /** Hold off while something else needs the processor, such as listening to the user. */
  const setPaused = useCallback(
    (value: boolean) => {
      paused.current = value;
      if (!value && !error && !importing) void run();
    },
    [error, importing, run],
  );

  const importModelFile = useCallback(async () => {
    setImporting(true);
    setError(null);
    try {
      const installed = await importModel();
      if (installed) {
        await releaseModel();
        skipped.current.clear();
        setModel(installed);
      }
    } catch (e) {
      setError(message(e));
    } finally {
      setImporting(false);
    }
  }, []);

  const deleteModel = useCallback(async () => {
    modelRef.current = null; // stop the loop now, not after the next render
    setModel(null);
    await releaseModel();
    try {
      await removeModel();
    } catch (e) {
      setError(message(e));
    }
  }, []);

  const retry = useCallback(() => {
    skipped.current.clear();
    setError(null);
  }, []);

  const done = useMemo(() => mails.filter((m) => summaries.has(mailKey(m))).length, [mails, summaries]);

  return {
    /** False on an app build without the native code; see ai/native.ts. */
    supported: summariesSupported,
    model,
    checking,
    importing,
    working,
    error,
    summaries,
    done,
    total: mails.length,
    importModelFile,
    deleteModel,
    retry,
    setPaused,
  };
}
