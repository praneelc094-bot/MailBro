import { CATEGORY_ORDER } from '../mail/grouping';
import type { MailCategory } from '../mail/types';
import type { ChatMessage } from './prompt';

/** What the model can choose from. It only picks what is meant; the app decides what happens. */
export const DOINGS = [
  'read',
  'count',
  'sort',
  'delete',
  'archive',
  'mark_read',
  'undo',
  'deadlines',
  'move_sender',
  'refresh',
  'turn_off',
  'help',
  'other',
] as const;

export type Request = {
  do: (typeof DOINGS)[number];
  group: MailCategory | null;
  /** Exactly one of the names given to the model. */
  sender: string | null;
  /** The sender to leave alone: "all except Amazon". */
  keep: string | null;
  /** Words to look for in the mails. */
  about: string;
};

const NONE = 'none';

const INSTRUCTIONS = `You control an email app. Turn what the user says into one JSON command.
"do" is one of:
read: find mails and read them out, or answer a question about a mail
count: say how many unread mails there are
sort: go through the mails group by group
delete, archive, mark_read: do that to the mails described
undo: take back the last change
deadlines: list deadlines
move_sender: always put a sender's mails in a group
refresh: check for new mail
turn_off: stop listening for "Hey Mail"
help: say what the app can do
other: anything else, such as writing or sending a mail
"group", "sender", "keep" (the sender to leave out) and "about" (the topic, in the user's words) are only filled in if the user says so. Otherwise they are "none", and "about" is empty.
Speech recognition may have misheard some words.`;

const EXAMPLES: [string, object][] = [
  ['could you tell me if the college wrote anything about my exam fee', { do: 'read', group: NONE, sender: NONE, keep: NONE, about: 'exam fee' }],
  ['get rid of all the promotions please', { do: 'delete', group: 'promotions', sender: NONE, keep: NONE, about: '' }],
  ['throw away the social stuff but not linkedin', { do: 'delete', group: 'social', sender: NONE, keep: 'LinkedIn', about: '' }],
  ['write a reply to my teacher', { do: 'other', group: NONE, sender: NONE, keep: NONE, about: '' }],
];

/** The chat that asks the model what was meant. `perhaps` is another way it may have been heard. */
export function buildCommandMessages(said: string, perhaps: string, senders: string[]): ChatMessage[] {
  const examples = EXAMPLES.map(([text, answer]) => `User: ${text}\n${JSON.stringify(answer)}`).join('\n');
  return [
    { role: 'system', content: `${INSTRUCTIONS}\n\n${examples}` },
    {
      role: 'user',
      content: `Senders: ${senders.join(', ') || NONE}\nUser: ${said}${perhaps ? `\n(perhaps: ${perhaps})` : ''}`,
    },
  ];
}

/** Holds the model to valid answers, so it can't invent a group or a sender. */
export function commandSchema(senders: string[]): object {
  const people = { type: 'string', enum: [NONE, ...senders] };
  return {
    type: 'object',
    properties: {
      do: { type: 'string', enum: DOINGS },
      group: { type: 'string', enum: [NONE, ...CATEGORY_ORDER] },
      sender: people,
      keep: people,
      about: { type: 'string', maxLength: 40 },
    },
    required: ['do', 'group', 'sender', 'keep', 'about'],
    additionalProperties: false,
  };
}

/** Read the model's answer. Null if it isn't a proper one. */
export function parseRequest(raw: string, senders: string[]): Request | null {
  let answer: Record<string, unknown>;
  try {
    answer = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
  const doing = DOINGS.find((d) => d === answer.do);
  if (!doing) return null;
  const person = (value: unknown) => senders.find((s) => s === value) ?? null;
  return {
    do: doing,
    group: CATEGORY_ORDER.find((c) => c === answer.group) ?? null,
    sender: person(answer.sender),
    keep: person(answer.keep),
    about: typeof answer.about === 'string' && answer.about !== NONE ? answer.about : '',
  };
}
