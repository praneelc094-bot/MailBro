import { createGmailProvider } from './gmail';
import { createOutlookProvider } from './outlook';
import { mailKey, type MailSummary } from './types';

/** How many mails' text to remember, so summaries and deadlines don't each download it. */
const KEEP = 60;

/** In memory only: mail bodies are never written to the phone's storage. */
const recent = new Map<string, Promise<string>>();

/** A mail's full text as plain text. Fails when offline. */
export function getMailText(mail: MailSummary): Promise<string> {
  const key = mailKey(mail);
  const known = recent.get(key);
  if (known) return known;

  const provider =
    mail.provider === 'gmail' ? createGmailProvider(mail.account) : createOutlookProvider(mail.account);
  const text = provider.getText(mail.id);
  recent.set(key, text);
  text.catch(() => recent.delete(key)); // let the next call try again
  if (recent.size > KEEP) recent.delete(recent.keys().next().value!);
  return text;
}
