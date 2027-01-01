import { accountKey, accountsOf, isSameAccount, shortName, type Account } from '../mail/accounts';
import { CATEGORY_LABEL, countSenders, type MailGroup, type SenderCount } from '../mail/grouping';
import { mailKey, type MailCategory, type MailSummary } from '../mail/types';
import { accountPhrases, isLooking, takeAccount, type Where } from './account';
import {
  commandPhrases,
  parseCommand,
  parseYesNo,
  YES_NO_PHRASES,
  type Command,
  type VoiceAction,
} from './commands';
import {
  countOf,
  forSpeech,
  mailDetails,
  mailLine,
  NUMBERS,
  sentence,
  senderName,
  spokenSenders,
  upcomingDeadline,
  type MailNotes,
} from './describe';
import { matchSenders, restoreNames, senderPhrases } from './senders';
import { applyFilter, describeFilter } from './understand';

/** How many mails are read out before waiting for "next". */
export const READ_AT_ONCE = 5;
/** Give up after this many answers in a row that were missing or not understood. */
const MAX_MISSES = 2;

export type Inbox = MailNotes & {
  groups: MailGroup[];
  /** All connected accounts, as listed on the screen. */
  accounts?: Account[];
};

/** A command that was already worked out, and the account it is about. */
export type Meant = Command & { where?: Where };

/** An action that has been read back and is waiting for a spoken "yes". */
type Question = {
  action: VoiceAction;
  /** Exactly the mails that were described; nothing else is touched. */
  mails: MailSummary[];
  /** It settles the whole group, so sorting moves on to the next one. */
  whole: boolean;
  lines: string[];
};

/** Where the conversation is. Plain data; every reply gives the next one. */
export type Talk = {
  /** Groups still to come while sorting; null when not sorting. */
  queue: MailCategory[] | null;
  /** What "these" means. */
  group: MailCategory | null;
  /** Only this account's mail is being talked about; null for all accounts. */
  account: Account | null;
  /** What "it" means: the one mail being talked about. */
  mail: MailSummary | null;
  /** What was last read out one by one, for "the second one". */
  listed: { mails: MailSummary[] } | { senders: SenderCount[] } | null;
  /** The group being read, for "next". */
  reading: { label: string; mails: MailSummary[]; offset: number; aside?: boolean } | null;
  question: Question | null;
  /** Mails handled in this conversation, which the inbox may still show for a moment. */
  handled: ReadonlySet<string>;
  misses: number;
  toldAboutUndo: boolean;
};

export const NEW_TALK: Talk = {
  queue: null,
  group: null,
  account: null,
  mail: null,
  listed: null,
  reading: null,
  question: null,
  handled: new Set(),
  misses: 0,
  toldAboutUndo: false,
};

export type Effect =
  | { kind: 'act'; question: Question }
  | { kind: 'undo' }
  /** From now on, mail from these addresses goes into this group. */
  | { kind: 'rule'; name: string; addresses: string[]; category: MailCategory }
  | { kind: 'refresh' }
  | { kind: 'wakeOff' };

export type Reply = {
  /** Spoken one after the other. */
  lines: string[];
  talk: Talk;
  /** To carry out now; `settle` then says how it went. */
  effect?: Effect;
  /** The conversation is over: stop listening. */
  end?: boolean;
};

const OPTIONS = 'Delete, archive, mark as read, keep, or read them?';
const WHAT_NOW = 'What should I do with them?';
const HINTS = ['sort my mail', 'mark as read', 'archive', 'undo', 'deadlines'];
const MAX_HINTS = 60;
const YES_OR_NO = 'Yes or no?';

/** Start listening again later: keep the place for "next" and "it", but drop anything half-finished. */
export function resume(talk: Talk): Talk {
  return { ...talk, queue: null, question: null, handled: new Set(), misses: 0 };
}

/** The groups as they are now, without mails handled a moment ago or in accounts that aren't meant. */
function groupsNow(talk: Talk, inbox: Inbox): MailGroup[] {
  return inbox.groups.flatMap((group) => {
    const mails = group.mails.filter(
      (m) => !talk.handled.has(mailKey(m)) && (!talk.account || isSameAccount(m, talk.account)),
    );
    return mails.length > 0 ? [{ ...group, mails, senders: countSenders(mails) }] : [];
  });
}

function accountsIn(inbox: Inbox): Account[] {
  return inbox.accounts ?? accountsOf(inbox.groups.flatMap((g) => g.mails));
}

/** " in your college account", if there are several to tell apart. */
function inAccount(account: Account | null, inbox: Inbox): string {
  const accounts = accountsIn(inbox);
  return account && accounts.length > 1 ? ` in your ${shortName(account.account, accounts)} account` : '';
}

/** What to listen for at this point. */
export function phrasesFor(talk: Talk, inbox: Inbox): string[] {
  if (talk.question) return YES_NO_PHRASES;
  const groups = groupsNow({ ...talk, account: null }, inbox);
  // The current group's senders first: the list is cut off when it gets long.
  const mails = [
    ...groups.filter((g) => g.category === talk.group),
    ...groups.filter((g) => g.category !== talk.group),
  ].flatMap((g) => g.senders);
  return [...accountPhrases(accountsIn(inbox)), ...commandPhrases(senderPhrases(mails))];
}

/** Words to expect at this point, for an engine that can hear any. */
export function hintsFor(talk: Talk, inbox: Inbox): string[] {
  if (talk.question) return ['yes', 'no', 'stop'];
  const senders = groupsNow({ ...talk, account: null }, inbox).flatMap((g) => g.senders);
  const accounts = accountsIn(inbox).length > 1 ? ['this account', 'college account', 'personal account'] : [];
  return [...new Set([...accounts, ...senders.slice(0, MAX_HINTS).map((s) => s.name), ...Object.values(CATEGORY_LABEL), ...HINTS])];
}

/** What was heard, with the senders' real names. */
export function withNames(heard: string, inbox: Inbox): string {
  return restoreNames(heard, inbox.groups.flatMap((g) => g.senders));
}

/** What to show while listening. */
export function hintFor(talk: Talk): string {
  if (talk.question) return `${talk.question.lines.join(' ')} Say “yes” or “no”.`;
  if (talk.queue) return `${talk.group ? CATEGORY_LABEL[talk.group] : ''}: delete, archive, keep or read them?`;
  return 'Listening… try “sort my mail”';
}

/** Move on to the next group that still has mail. */
function nextGroup(talk: Talk, inbox: Inbox, first = false): Reply {
  const groups = groupsNow(talk, inbox);
  const queue = talk.queue ?? [];
  const at = queue.findIndex((c) => groups.some((g) => g.category === c));
  if (at < 0) {
    return {
      lines: ['That was the last group.'],
      talk: { ...talk, queue: null, group: null, account: null, mail: null, listed: null, reading: null },
    };
  }
  const group = groups.find((g) => g.category === queue[at])!;
  return {
    lines: [
      `${group.label}, ${countOf(group.mails.length, 'mail')}: ${spokenSenders(group.senders)}.`,
      first ? OPTIONS : WHAT_NOW,
    ],
    talk: {
      ...talk,
      queue: queue.slice(at + 1),
      group: group.category,
      mail: null,
      listed: { senders: group.senders },
      reading: null,
    },
  };
}

/** Talk about this group from now on. While sorting, the one being left comes back afterwards. */
function focus(talk: Talk, category: MailCategory): Talk {
  if (talk.group === category) return talk;
  const queue = talk.queue && [...(talk.group ? [talk.group] : []), ...talk.queue.filter((c) => c !== category)];
  return { ...talk, queue, group: category, mail: null, listed: null, reading: null };
}

function readOn(talk: Talk, inbox: Inbox, now: number): Reply {
  const { label, mails, offset, aside } = talk.reading!;
  // Mails that aren't a group aren't what "them" means while sorting, so say what is.
  const back = aside && talk.group ? [`Back to ${CATEGORY_LABEL[talk.group]}.`] : [];
  const end = Math.min(offset + READ_AT_ONCE, mails.length);
  const left = mails.length - end;
  return {
    lines: [
      ...(offset === 0 ? [`${label}, ${countOf(mails.length, 'mail')}.`] : []),
      ...mails.slice(offset, end).map((mail, i) => mailLine(mail, offset + i, inbox, now)),
      left > 0 ? `${left} more. Say next to hear them.` : `That's all of ${label}.`,
      ...(left === 0 && talk.queue ? [...back, WHAT_NOW] : []),
    ],
    talk: {
      ...talk,
      mail: null,
      listed: { mails: mails.slice(0, end) },
      reading: left > 0 ? { label, mails, offset: end, aside } : null,
    },
  };
}

/** The numbered senders, for when a name wasn't recognised. */
function listSenders(talk: Talk, senders: SenderCount[], problem: string, hint: string): Reply {
  const listed = senders.slice(0, READ_AT_ONCE);
  const names = listed.map((s, i) => `${NUMBERS[i]}, ${senderName(s.name)}`);
  return {
    lines: [problem, `The senders are: ${names.join('; ')}.`, hint],
    talk: { ...talk, listed: { senders: listed } },
  };
}

function askWhatToKeep(talk: Talk, senders: SenderCount[]): Reply {
  return listSenders(talk, senders, "Sorry, I didn't catch what to keep.", 'Say it again with a number, like: delete all except number one.');
}

/** Read what these senders wrote. */
function readSenders(talk: Talk, senders: SenderCount[], inbox: Inbox, now: number): Reply {
  const mails = groupsNow(talk, inbox)
    .flatMap((g) => g.mails)
    .filter(isFrom(senders));
  if (mails.length === 0) return { lines: ["That's already done."], talk };
  return readThese(talk, mails, senders.map((s) => senderName(s.name)).join(' and '), inbox, now);
}

/** Read some mails that aren't a group: a single one in detail, several one by one. */
function readThese(talk: Talk, mails: MailSummary[], label: string, inbox: Inbox, now: number): Reply {
  // Outside sorting, "these" must not quietly mean a group that was talked about before.
  const next = { ...talk, group: talk.queue ? talk.group : null };
  if (mails.length === 1) return { lines: mailDetails(mails[0], inbox, now), talk: { ...next, mail: mails[0], reading: null } };
  return readOn({ ...next, reading: { label, mails, offset: 0, aside: true } }, inbox, now);
}

function isFrom(senders: SenderCount[]): (mail: MailSummary) => boolean {
  const addresses = new Set(senders.map((s) => s.address.toLowerCase()));
  return (mail) => addresses.has(mail.fromAddress.toLowerCase());
}

function describeMail(mail: MailSummary): string {
  return `the mail from ${senderName(mail.fromName)}, ${forSpeech(mail.subject) || 'with no subject'}`;
}

/** How many mails each account has, if there are several. */
function perAccount(mails: MailSummary[]): string[] {
  const accounts = accountsOf(mails);
  if (accounts.length < 2) return [];
  const parts = accounts.map((a) => `${mails.filter((m) => isSameAccount(m, a)).length} for ${shortName(a.account, accounts)}`);
  return [`${parts.join(', ')}.`];
}

const WHICH_MAIL = 'Which mail do you mean? Say read them, then for example: delete number two.';

/**
 * Work out exactly which mails are meant, and read that back as a yes-or-no question.
 * `named` is the account that was asked for, if any; `aside` if that's not what is being sorted.
 */
function ask(command: Extract<Command, { kind: 'act' }>, before: Talk, inbox: Inbox, named: Account | null, aside: boolean): Reply {
  const { action, target } = command;
  const filter = target.filter ?? null;
  const talk = target.category ? focus(before, target.category) : before;
  const say = (...lines: string[]): Reply => ({ lines, talk });

  const groups = groupsNow(talk, inbox);
  const group = groups.find((g) => g.category === talk.group);
  let mails: MailSummary[];
  let label = '';
  let whole = false;
  /** A mail was pointed at, so the account only confirms which one. */
  let pointed = false;

  if (target.number !== null) {
    if (target.sender !== null || command.except !== null) return say("Sorry, I didn't catch that. Try one step at a time.");
    if (!talk.listed || !('mails' in talk.listed)) return say('Say read them first, then give me the number.');
    const mail = talk.listed.mails[target.number - 1];
    if (!mail) return say(`I haven't read out a number ${NUMBERS[target.number - 1]}.`);
    mails = [mail];
    pointed = true;
  } else if (talk.mail && !target.plural && !target.category && !target.sender && !filter && command.except === null) {
    mails = [talk.mail];
    pointed = true;
  } else if (group) {
    ({ mails, label } = group);
    whole = target.sender === null && !filter && !aside;
  } else if (target.category) {
    return say(`No unread mails in ${CATEGORY_LABEL[target.category]}${inAccount(talk.account, inbox)}.`);
  } else if (target.sender || filter || (named && target.plural)) {
    mails = groups.flatMap((g) => g.mails);
    label = 'unread';
  } else {
    return say(target.single ? WHICH_MAIL : 'Which group? Say, for example: delete promotions.');
  }
  mails = mails.filter((m) => !talk.handled.has(mailKey(m)));
  if (mails.length === 0) {
    return say(pointed || !talk.account ? "That's already done." : `No unread mails${inAccount(talk.account, inbox)}.`);
  }
  if (pointed && named && !isSameAccount(mails[0], named)) {
    return say(`That mail is${inAccount(mails[0], inbox)}, so I changed nothing.`);
  }

  if (target.sender !== null) {
    const senders = countSenders(mails);
    const match = matchSenders(target.sender, senders);
    if (!match.sure || match.numbers.length > 0) {
      return say("Sorry, I didn't catch which mails you mean.", 'Say delete all, or delete all except a sender.');
    }
    mails = mails.filter(isFrom(match.senders));
  }
  if (filter) {
    mails = applyFilter(mails, filter, inbox, true);
    if (mails.length === 0) return say(`I didn't find any mails ${describeFilter(filter)}.`);
  }

  if (target.single && mails.length > 1) return say(WHICH_MAIL);

  let kept: MailSummary[] = [];
  if (command.except !== null) {
    const senders = countSenders(mails);
    const match = matchSenders(command.except, senders);
    const { listed } = talk;
    const byNumber = match.numbers.map((n) => {
      if (listed && 'mails' in listed) return listed.mails.slice(n - 1, n);
      return mails.filter(isFrom((listed?.senders ?? []).slice(n - 1, n)));
    });
    const keep = new Set([...mails.filter(isFrom(match.senders)), ...byNumber.flat()].map(mailKey));
    kept = mails.filter((m) => keep.has(mailKey(m)));
    if (!match.sure || kept.length === 0 || byNumber.some((found) => found.length === 0)) {
      return askWhatToKeep(talk, senders);
    }
    mails = mails.filter((m) => !keep.has(mailKey(m)));
    if (mails.length === 0) return say('That would keep all of them, so there is nothing to do.');
  }

  const place = inAccount(pointed ? named : talk.account, inbox);
  const what =
    mails.length === 1
      ? `${describeMail(mails[0])}${place && `,${place}`}`
      : `${mails.length} ${label} mails${filter ? ` ${describeFilter(filter)}` : ''}${place}`;
  const and = kept.length > 0 ? `, and keep ${spokenSenders(countSenders(kept))}` : '';
  const verb = { trash: `Move ${what}${mails.length === 1 ? ',' : ''} to Trash`, archive: `Archive ${what}`, markRead: `Mark ${what}${mails.length === 1 && place ? ',' : ''} as read` }[action];
  const lines = [
    `${verb}${and}?`,
    ...(mails.length > 1 ? [`That's ${spokenSenders(countSenders(mails), 4)}.`] : []),
    ...(accountsOf(mails).length > 1 ? [`They are in ${accountsOf(mails).length} accounts.`] : []),
    YES_OR_NO,
  ];
  return { lines, talk: { ...talk, question: { action, mails, whole, lines }, misses: 0 } };
}

function answerQuestion(heard: string | null, talk: Talk): Reply {
  const question = talk.question!;
  const answer = heard === null ? null : parseYesNo(heard);
  const without = { ...talk, question: null, misses: 0 };
  switch (answer) {
    case 'yes':
      return { lines: [], talk: without, effect: { kind: 'act', question } };
    case 'no':
      return { lines: ['Okay, nothing changed.', ...(talk.queue ? [OPTIONS] : [])], talk: without };
    case 'stop':
      return { lines: ['Okay, nothing changed.'], talk: without, end: true };
    case null:
      if (talk.misses + 1 >= MAX_MISSES) {
        return { lines: ["I didn't hear a clear yes, so nothing changed."], talk: without, end: true };
      }
      return { lines: ['Sorry, was that a yes or a no?', ...question.lines], talk: { ...talk, misses: talk.misses + 1 } };
  }
}

/** Nothing usable was heard. */
function missed(heard: string | null, talk: Talk): Reply {
  const misses = talk.misses + 1;
  if (misses >= MAX_MISSES || (heard === null && !talk.queue)) {
    return { lines: talk.queue ? ["I'll stop here."] : [], talk: { ...talk, misses: 0 }, end: true };
  }
  const hint = talk.queue ? OPTIONS : "Try: what's new, or: sort my mail.";
  return { lines: heard === null ? [hint] : ["Sorry, I didn't catch that.", hint], talk: { ...talk, misses } };
}

/** The account that "this account" means: the one of the mail or mails being talked about. */
function currentAccount(talk: Talk, accounts: Account[]): Account | null {
  if (talk.mail) return accountsOf([talk.mail])[0];
  if (talk.account) return talk.account;
  const listed = talk.listed && 'mails' in talk.listed ? accountsOf(talk.listed.mails) : [];
  if (listed.length === 1) return listed[0];
  return accounts.length === 1 ? accounts[0] : null;
}

/** True if the command goes on about the mails of before, so also about the same account. */
function goesOn(command: Command, talk: Talk): boolean {
  if (talk.queue) return true;
  switch (command.kind) {
    case 'act': {
      const { category, sender, filter } = command.target;
      return !sender && !filter && (!category || category === talk.group);
    }
    case 'read':
      return !command.category;
    case 'overview':
    case 'sort':
    case 'readFrom':
    case 'find':
    case 'deadlines':
      return false;
    default:
      return true;
  }
}

function askWhichAccount(talk: Talk, accounts: Account[]): Reply {
  const names = accounts.slice(0, NUMBERS.length).map((a, i) => `${NUMBERS[i]}, ${shortName(a.account, accounts)}`);
  return {
    lines: [
      "I'm not sure which account you mean, so I changed nothing.",
      `Your accounts are: ${names.join('; ')}.`,
      'Say, for example: delete promotions in the first account.',
    ],
    talk,
  };
}

/**
 * What to do about what was heard (null: silence), or about a command that was already
 * worked out. Changes nothing by itself.
 */
export function respond(heard: string | Meant | null, before: Talk, inbox: Inbox, now = Date.now()): Reply {
  const given = typeof heard === 'string' ? null : heard;
  // A question is only ever answered by plain words.
  if (before.question) return answerQuestion(typeof heard === 'string' ? heard : null, before);
  const full = typeof heard === 'string' ? withNames(heard, inbox) : null;
  const everyone = inbox.groups.flatMap((g) => g.senders);
  const accounts = accountsIn(inbox);
  const taken = full === null ? null : takeAccount(full, accounts, everyone);
  const where = taken ? taken.where : (given?.where ?? null);
  const said = taken ? taken.rest : null;
  let command: Command = given ?? (said === null ? { kind: 'unknown' } : parseCommand(said));
  if (said !== null && command.kind === 'unknown') {
    // Just a name: "amazon".
    const { senders, numbers, sure } = matchSenders(said, everyone);
    if (sure && senders.length > 0 && numbers.length === 0) command = { kind: 'readFrom', sender: said };
    // Just an account: "what's in my college account".
    else if (where && where !== 'unknown' && isLooking(said)) command = { kind: 'overview' };
  }
  if (command.kind === 'unknown') return missed(full, before);

  const changes = command.kind === 'act' || command.kind === 'unclear';
  if (where === 'unknown' && changes) return askWhichAccount({ ...before, misses: 0 }, accounts);
  const named = where === 'this' ? currentAccount(before, accounts) : typeof where === 'object' ? where : null;
  // For "this mail of this account", what's missing is the mail.
  if (where === 'this' && !named && !(command.kind === 'act' && command.target.single)) {
    return askWhichAccount({ ...before, misses: 0 }, accounts);
  }
  const account = named ?? (where !== 'all' && goesOn(command, before) ? before.account : null);
  const reply = carryOn(command, { ...before, account, misses: 0 }, inbox, now, named, before.account);
  // While sorting, an account is only meant for this once. Then it goes on as before.
  const goBack = before.queue && reply.talk.queue && command.kind !== 'sort';
  return goBack ? { ...reply, talk: { ...reply.talk, account: before.account } } : reply;
}

/** `named` is the account that was asked for now, `usual` the one it was about before. */
function carryOn(
  command: Exclude<Command, { kind: 'unknown' }>,
  talk: Talk,
  inbox: Inbox,
  now: number,
  named: Account | null,
  usual: Account | null,
): Reply {
  const place = inAccount(talk.account, inbox);
  /** Sorting, but this is about other accounts than the rest of it. */
  const aside = talk.queue !== null && (talk.account && accountKey(talk.account)) !== (usual && accountKey(usual));
  const groups = groupsNow(talk, inbox);
  const say = (...lines: string[]): Reply => ({ lines, talk });

  switch (command.kind) {
    case 'stop':
      return { lines: [], talk, end: true };
    case 'yes':
      return say("There's nothing waiting for a yes.", ...(talk.queue ? [OPTIONS] : []));
    case 'no':
      return say(talk.queue ? OPTIONS : 'Okay.');
    case 'help':
      return say(
        talk.queue
          ? 'You can say: delete all, delete all except Amazon, delete all except number two, archive, mark as read, keep, read them, undo, or stop.'
          : "You can say: what's new, sort my mail, read promotions, what's in the mail from, and a name, delete promotions, any deadlines, undo, or stop.",
      );
    case 'undo':
      return { lines: [], talk, effect: { kind: 'undo' } };
    case 'refresh':
      return { lines: [], talk, effect: { kind: 'refresh' } };
    case 'wakeOff':
      return { lines: [], talk, effect: { kind: 'wakeOff' } };
    case 'unable':
      return say("I can't do that yet.", 'I can find, read, sort, delete, archive and mark your mail, or always put a sender in one group.');
    case 'unclear':
      return say("Sorry, I'm not sure which mails you mean, so I changed nothing.", 'Say, for example: delete promotions older than a week.');
    case 'rule': {
      const { senders } = matchSenders(command.sender, countSenders(groups.flatMap((g) => g.mails)));
      if (senders.length === 0) return say("Sorry, I didn't catch which sender you mean.");
      const name = senders.map((s) => senderName(s.name)).join(' and ');
      const addresses = senders.map((s) => s.address);
      return { lines: [], talk, effect: { kind: 'rule', name, addresses, category: command.category } };
    }
    case 'find': {
      let mails = groups.filter((g) => !command.category || g.category === command.category).flatMap((g) => g.mails);
      if (command.sender) mails = mails.filter(isFrom(matchSenders(command.sender, countSenders(mails)).senders));
      mails = applyFilter(mails, command.filter, inbox, false);
      const which = [command.sender ? `from ${command.sender}` : '', describeFilter(command.filter)].filter(Boolean).join(' ');
      if (mails.length === 0) return say(`I didn't find any unread mails ${which}${place}.`);
      return readThese(talk, mails, `Mails ${which}`, inbox, now);
    }
    case 'act':
      return ask(command, talk, inbox, named, aside);
    case 'sort':
      if (groups.length === 0) return say(`You have no unread mails${place}.`);
      return nextGroup({ ...talk, queue: groups.map((g) => g.category), group: null }, inbox, true);
    case 'keep':
      return talk.queue ? nextGroup(talk, inbox) : say('Okay, I left them.');
    case 'overview': {
      const total = groups.reduce((sum, g) => sum + g.mails.length, 0);
      if (total === 0) return say(`You have no unread mails${place}.`);
      return say(
        `You have ${countOf(total, 'unread mail')}${place}.`,
        ...perAccount(groups.flatMap((g) => g.mails)),
        `${groups.map((g) => `${g.mails.length} in ${g.label}`).join(', ')}.`,
        ...(talk.queue ? [] : [`Say sort ${place ? 'this account' : 'my mail'} to go through them.`]),
      );
    }
    case 'deadlines': {
      const due = groups
        .flatMap((g) => g.mails)
        .map((mail) => ({ mail, at: upcomingDeadline(mail, inbox, now)?.at }))
        .filter((d): d is { mail: MailSummary; at: number } => d.at !== undefined)
        .sort((a, b) => a.at - b.at)
        .map((d) => d.mail);
      if (due.length === 0) return say(`I didn't find any deadlines in your unread mails${place}.`);
      const listed = due.slice(0, READ_AT_ONCE);
      const left = due.length - listed.length;
      return {
        lines: [
          `${countOf(due.length, 'mail')} with a deadline${place}.`,
          ...listed.map((mail, i) => mailLine(mail, i, inbox, now)),
          ...(left > 0 ? [`And ${left} more.`] : []),
        ],
        // These come from several groups, so outside sorting "these" no longer means one group.
        talk: { ...talk, group: talk.queue ? talk.group : null, mail: null, listed: { mails: listed }, reading: null },
      };
    }
    case 'read': {
      const category = command.category ?? talk.group ?? groups[0]?.category;
      const group = groups.find((g) => g.category === category);
      if (!group) {
        return say(category ? `No unread mails in ${CATEGORY_LABEL[category]}${place}.` : `You have no unread mails${place}.`);
      }
      const reading = { label: `${group.label}${place}`, mails: group.mails, offset: 0, aside };
      return readOn({ ...focus(talk, group.category), reading }, inbox, now);
    }
    case 'readFrom': {
      const senders = countSenders(groups.flatMap((g) => g.mails));
      if (senders.length === 0) return say(`You have no unread mails${place}.`);
      const match = matchSenders(command.sender, senders);
      if (match.senders.length > 0 && match.numbers.length === 0) return readSenders(talk, match.senders, inbox, now);
      return listSenders(talk, senders, "Sorry, I didn't catch whose mail you mean.", 'Say, for example: read number one.');
    }
    case 'readOne': {
      const sender = talk.listed && 'senders' in talk.listed ? talk.listed.senders[command.number - 1] : undefined;
      if (sender) return readSenders(talk, [sender], inbox, now);
      if (!talk.listed || !('mails' in talk.listed)) return say('Say read them first, then give me the number.');
      const mail = talk.listed.mails[command.number - 1];
      if (!mail) return say(`I haven't read out a number ${NUMBERS[command.number - 1]}.`);
      return { lines: mailDetails(mail, inbox, now), talk: { ...talk, mail } };
    }
    case 'next':
      if (talk.reading) return readOn(talk, inbox, now);
      return talk.queue ? nextGroup(talk, inbox) : say('Nothing more to read. Say read, and the name of a group.');
  }
}

const DONE: Record<VoiceAction, string> = {
  trash: 'moved to Trash',
  archive: 'archived',
  markRead: 'marked as read',
};

/**
 * Say how an effect went and carry on. For 'act', `changed` is the question's mails;
 * for 'undo', the mails put back; otherwise nothing in particular. Null means it didn't work.
 */
export function settle(effect: Effect, changed: MailSummary[] | null, talk: Talk, inbox: Inbox): Reply {
  if (effect.kind === 'refresh') return respond("what's new", talk, inbox);
  if (effect.kind === 'wakeOff') {
    return { lines: ['Okay, I no longer listen for Hey Mail. You can turn it back on in the app.'], talk, end: true };
  }
  if (effect.kind === 'rule') {
    if (!changed) return { lines: ["I couldn't save that, so nothing changed."], talk };
    return { lines: [`Okay, mail from ${effect.name} now always goes to ${CATEGORY_LABEL[effect.category]}.`], talk };
  }
  if (effect.kind === 'undo') {
    if (!changed) return { lines: ["There's nothing to undo."], talk };
    const handled = new Set(talk.handled);
    for (const mail of changed) handled.delete(mailKey(mail));
    const back = changed.length === 1 ? `${sentence(describeMail(changed[0]))} It's back.` : `${changed.length} mails are back.`;
    return {
      lines: [`Undone: ${back}`, ...(talk.queue && talk.group ? [`Now ${CATEGORY_LABEL[talk.group]}. ${WHAT_NOW}`] : [])],
      talk: { ...talk, handled },
    };
  }

  const { action, whole } = effect.question;
  if (!changed) return { lines: ["I couldn't save that, so nothing changed."], talk, end: true };
  const next: Talk = {
    ...talk,
    handled: new Set([...talk.handled, ...changed.map(mailKey)]),
    mail: null,
    toldAboutUndo: true,
  };
  const done = [
    `Done, ${countOf(changed.length, 'mail')} ${DONE[action]}.`,
    ...(talk.toldAboutUndo ? [] : ['Say undo if that was wrong.']),
  ];
  if (!talk.queue) return { lines: done, talk: next };

  const left = groupsNow(next, inbox).find((g) => g.category === talk.group);
  if (!whole && left) {
    return { lines: [...done, `${left.mails.length} left in ${left.label}. ${WHAT_NOW}`], talk: next };
  }
  const reply = nextGroup(next, inbox);
  return { ...reply, lines: [...done, ...reply.lines] };
}
