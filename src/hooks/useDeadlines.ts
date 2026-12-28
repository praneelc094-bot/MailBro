import { useEffect, useRef, useState } from 'react';

import { mapLimit } from '../lib/mapLimit';
import { findDeadline, type Deadline } from '../mail/deadline';
import { loadDeadlines, saveDeadline } from '../mail/deadlineStore';
import { getMailText } from '../mail/mailText';
import { mailKey, type MailSummary } from '../mail/types';

/**
 * Deadlines stated in these mails, keyed by mailKey(). Found with rules, not the
 * model, so this works without one. Each mail is checked once and remembered.
 */
export function useDeadlines(mails: MailSummary[]): ReadonlyMap<string, Deadline | null> {
  const [deadlines, setDeadlines] = useState<Map<string, Deadline | null>>(() => new Map());
  const [loaded, setLoaded] = useState(false);
  /** Checked, or being checked now. */
  const seen = useRef(new Set<string>());

  useEffect(() => {
    (async () => {
      const saved = await loadDeadlines().catch(() => new Map<string, Deadline | null>());
      for (const key of saved.keys()) seen.current.add(key);
      setDeadlines(saved);
      setLoaded(true);
    })();
  }, []);

  useEffect(() => {
    if (!loaded) return;
    const unchecked = mails.filter((m) => !seen.current.has(mailKey(m)));
    if (unchecked.length === 0) return;
    for (const mail of unchecked) seen.current.add(mailKey(mail));

    (async () => {
      const found = await mapLimit(unchecked, 4, async (mail): Promise<[string, Deadline | null]> => {
        const key = mailKey(mail);
        try {
          const deadline = findDeadline(mail.subject, await getMailText(mail), mail.receivedAt);
          await saveDeadline(mail, deadline).catch(() => undefined);
          return [key, deadline];
        } catch {
          // Offline: go by the preview for now, and check the full text another time.
          seen.current.delete(key);
          return [key, findDeadline(mail.subject, mail.snippet, mail.receivedAt)];
        }
      });
      setDeadlines((current) => new Map([...current, ...found]));
    })();
  }, [loaded, mails]);

  return deadlines;
}
