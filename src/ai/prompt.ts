import { compactForPrompt, cutText } from '../lib/text';

export type ChatMessage = { role: 'system' | 'user'; content: string };

const INSTRUCTIONS = [
  'You write one-line summaries of emails for a busy reader.',
  "Use the email's own words where you can.",
  'Never add anything that is not in the email.',
  'Reply with the summary only: one line, at most 15 words, no quotes, no label.',
].join(' ');

/** The chat messages that ask the model for a one-line summary of one mail, using up to `maxChars` of its text. */
export function buildSummaryMessages(
  mail: { fromName: string; subject: string },
  text: string,
  maxChars: number,
): ChatMessage[] {
  return [
    { role: 'system', content: INSTRUCTIONS },
    {
      role: 'user',
      content: `From: ${cutText(mail.fromName, 60)}\nSubject: ${cutText(mail.subject, 120)}\n\n${compactForPrompt(text, maxChars)}`,
    },
  ];
}

/** Longest summary shown; longer model output is cut at a word boundary. */
const MAX_SUMMARY_CHARS = 140;

/**
 * Tidy what the model wrote into a single display line. Small models sometimes add
 * a "Summary:" label, quotes, markdown or a second line. Returns null if nothing
 * usable is left.
 */
export function cleanSummary(raw: string): string | null {
  const firstLine = raw
    .replace(/<end_of_turn>|<eos>/g, '')
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line.length > 0);
  if (!firstLine) return null;

  let line = firstLine
    .replace(/^(\*\*|__)?\s*(one-line )?summary\s*:?\s*(\*\*|__)?\s*:?\s*/i, '')
    .replace(/^[-*•]\s+/, '')
    .replace(/\*\*|__/g, '')
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!line) return null;

  if (line.length > MAX_SUMMARY_CHARS) {
    const cut = line.slice(0, MAX_SUMMARY_CHARS);
    line = `${cut.slice(0, Math.max(cut.lastIndexOf(' '), MAX_SUMMARY_CHARS * 0.6)).trimEnd()}…`;
  }
  return line;
}
