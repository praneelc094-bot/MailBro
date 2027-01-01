import { groupMails } from '../mail/grouping';
import { mailKey, type MailCategory, type MailSummary } from '../mail/types';
import type { Filter } from './commands';
import { NEW_TALK, phrasesFor, respond, resume, settle, type Inbox, type Talk } from './conversation';

const NOW = new Date(2026, 11, 28, 10, 0).getTime();
let nextId = 0;

function mails(category: MailCategory, ...from: string[]): MailSummary[] {
  return from.map((fromName) => {
    const id = String(++nextId);
    return {
      id,
      provider: 'gmail',
      account: 'me',
      fromName,
      fromAddress: `${fromName.replace(/\s/g, '')}@x.in`,
      subject: `Subject ${id}`,
      snippet: `Snippet ${id}`,
      receivedAt: 100000 - Number(id),
      category,
    };
  });
}

/** A phone with these mails: says things, and records what really happens to mail. */
class Phone {
  talk: Talk = NEW_TALK;
  done: { action: string; ids: string[] }[] = [];
  ended = false;
  saveFails = false;
  private gone = new Map<string, string>();
  private history: { action: string; mails: MailSummary[] }[] = [];

  constructor(
    readonly all: MailSummary[],
    readonly notes: Partial<Inbox> = {},
  ) {}

  get inbox(): Inbox {
    const left = this.all.filter((m) => !this.gone.has(mailKey(m)));
    return { groups: groupMails(left, []), summaries: new Map(), deadlines: new Map(), ...this.notes };
  }

  /** Say something (null: stay silent) and get back what Hey Mail says. */
  say(heard: string | null): string {
    // The inbox as it was before: the real one updates a moment later too.
    const inbox = this.inbox;
    let reply = respond(heard, this.talk, inbox, NOW);
    if (reply.effect) {
      let changed: MailSummary[] | null = null;
      if (reply.effect.kind === 'act' && !this.saveFails) {
        const { action, mails: targets } = reply.effect.question;
        changed = targets;
        this.history.push({ action, mails: targets });
        this.done.push({ action, ids: targets.map((m) => m.id) });
        for (const m of targets) this.gone.set(mailKey(m), action);
      } else if (reply.effect.kind === 'undo') {
        changed = this.history.pop()?.mails ?? null;
        for (const m of changed ?? []) this.gone.delete(mailKey(m));
      }
      reply = settle(reply.effect, changed, reply.talk, inbox);
    }
    this.talk = reply.talk;
    this.ended = reply.end ?? false;
    return reply.lines.join(' ');
  }
}

const ids = (list: MailSummary[]) => list.map((m) => m.id);

test('sorts group by group: delete all except one sender, keep, archive', () => {
  const primary = mails('primary', 'College');
  const updates = mails('updates', 'Bank', 'Bank');
  const promos = mails('promotions', 'Amazon', 'Swiggy', 'Amazon', 'Myntra');
  const phone = new Phone([...primary, ...updates, ...promos]);

  expect(phone.say('sort my mail')).toBe('Primary, 1 mail: 1 from College. Delete, archive, mark as read, keep, or read them?');
  expect(phone.say('keep')).toBe('Updates, 2 mails: 2 from Bank. What should I do with them?');
  expect(phone.say('archive')).toBe("Archive 2 Updates mails? That's 2 from Bank. Yes or no?");
  expect(phone.done).toEqual([]);
  expect(phone.say('yes')).toBe(
    'Done, 2 mails archived. Say undo if that was wrong. Promotions, 4 mails: 2 from Amazon, 1 from Myntra, and 1 from Swiggy. What should I do with them?',
  );
  expect(phone.say('delete all except amazon')).toBe(
    "Move 2 Promotions mails to Trash, and keep 2 from Amazon? That's 1 from Myntra, and 1 from Swiggy. Yes or no?",
  );
  expect(phone.say('yes')).toBe('Done, 2 mails moved to Trash. That was the last group.');
  expect(phone.done).toEqual([
    { action: 'archive', ids: ids(updates) },
    { action: 'trash', ids: ids([promos[1], promos[3]]) },
  ]);
});

test.each(['no', 'cancel', 'yes no', 'stop', '[unk] yes', '[unk]', null])('nothing changes on %j', (heard) => {
  const phone = new Phone(mails('promotions', 'Amazon', 'Swiggy'));
  phone.say('delete promotions');
  expect(phone.say(heard)).toMatch(/nothing changed|yes or a no/);
  phone.say(heard);
  expect(phone.done).toEqual([]);
});

test('an unclear answer is asked once more, then dropped', () => {
  const phone = new Phone(mails('promotions', 'Amazon', 'Swiggy'));
  phone.say('delete promotions');
  expect(phone.say('[unk]')).toMatch(/^Sorry, was that a yes or a no\? Move 2 Promotions/);
  expect(phone.say(null)).toBe("I didn't hear a clear yes, so nothing changed.");
  expect(phone.ended).toBe(true);
  phone.talk = resume(phone.talk);
  expect(phone.say('yes')).toBe("There's nothing waiting for a yes.");
  expect(phone.done).toEqual([]);
});

test('a question only listens for an answer', () => {
  const phone = new Phone(mails('promotions', 'Yes Bank', 'Swiggy'));
  expect(phrasesFor(phone.talk, phone.inbox)).toContain('except swig e');
  phone.say('delete promotions');
  expect(phrasesFor(phone.talk, phone.inbox)).toEqual(['yes', 'no', "no don't", 'cancel', 'stop', '[unk]']);
});

test('a sender it did not catch is never treated as "all"', () => {
  const phone = new Phone(mails('promotions', 'Amazon', 'Swiggy', 'Amazon'));
  phone.say('sort my mail');
  for (const heard of ['delete all except', 'delete all except [unk]', 'delete all except amazon and [unk]']) {
    expect(phone.say(heard)).toBe(
      "Sorry, I didn't catch what to keep. The senders are: one, Amazon; two, Swiggy. Say it again with a number, like: delete all except number one.",
    );
    expect(phone.talk.question).toBeNull();
  }
  expect(phone.say('delete [unk]')).toMatch(/^Sorry/);
  expect(phone.talk.question).toBeNull();

  phone.say('delete all except number two');
  phone.say('yes');
  expect(phone.done).toEqual([{ action: 'trash', ids: ids([phone.all[0], phone.all[2]]) }]);
});

test('single mails: read, then act on one, and carry on with the rest', () => {
  const phone = new Phone(mails('promotions', 'Amazon', 'Swiggy', 'Myntra'));
  phone.say('sort my mail');
  expect(phone.say('delete the second one')).toMatch(/read them first/);
  expect(phone.say('read them')).toMatch(/One\. From Amazon\..*Two\. From Swiggy\..*What should I do with them\?$/);
  const [, swiggy, myntra] = phone.all;
  expect(phone.say('read the second one')).toBe(`From Swiggy. ${swiggy.subject}. ${swiggy.snippet}.`);
  expect(phone.say('delete it')).toBe(`Move the mail from Swiggy, ${swiggy.subject}, to Trash? Yes or no?`);
  expect(phone.say('yes')).toMatch(/2 left in Promotions/);
  expect(phone.say('delete the second one')).toBe("That's already done.");
  phone.say('delete the third one');
  phone.say('yes');
  expect(phone.done.map((d) => d.ids)).toEqual([[swiggy.id], [myntra.id]]);
});

test('"these" is the whole group even after reading one mail', () => {
  const phone = new Phone(mails('promotions', 'Amazon', 'Swiggy'));
  phone.say('read promotions');
  phone.say('read the first one');
  expect(phone.say('delete these')).toMatch(/^Move 2 Promotions mails/);
});

test('mails from one sender', () => {
  const phone = new Phone([...mails('primary', 'Amazon'), ...mails('promotions', 'Amazon', 'Swiggy')]);
  expect(phone.say('delete everything from amazon')).toBe("Move 2 unread mails to Trash? That's 2 from Amazon. Yes or no?");
  phone.say('yes');
  expect(phone.done[0].ids).toEqual(ids(phone.all.slice(0, 2)));
});

test('undo brings mails back and carries on', () => {
  const phone = new Phone([...mails('updates', 'Bank', 'Bank'), ...mails('promotions', 'Amazon')]);
  phone.say('sort my mail');
  phone.say('delete');
  phone.say('yes');
  expect(phone.say('undo')).toBe('Undone: 2 mails are back. Now Promotions. What should I do with them?');
  expect(phone.inbox.groups.map((g) => g.mails.length)).toEqual([2, 1]);
  expect(phone.say('delete updates')).toMatch(/^Move 2 Updates mails/);
  phone.say('no');
  expect(phone.say('undo')).toBe("There's nothing to undo.");
});

test('says so when a change could not be saved', () => {
  const phone = new Phone(mails('promotions', 'Amazon', 'Swiggy'));
  phone.saveFails = true;
  phone.say('delete promotions');
  expect(phone.say('yes')).toBe("I couldn't save that, so nothing changed.");
  expect(phone.ended).toBe(true);
});

test('new mail arriving during the question is left alone', () => {
  const phone = new Phone(mails('promotions', 'Amazon', 'Swiggy'));
  phone.say('delete promotions');
  const before = ids(phone.all);
  phone.all.push(...mails('promotions', 'Amazon'));
  phone.say('yes');
  expect(phone.done[0].ids).toEqual(before);
});

test('jumping to another group comes back to the skipped one', () => {
  const phone = new Phone([...mails('primary', 'College'), ...mails('promotions', 'Amazon')]);
  phone.say('sort my mail');
  phone.say('delete promotions');
  expect(phone.say('yes')).toMatch(/Primary, 1 mail/);
});

test('reads five at a time; "next" carries on, then moves to the next group', () => {
  const phone = new Phone([...mails('social', ...Array(7).fill('Friend')), ...mails('promotions', 'Amazon')]);
  phone.say('sort my mail');
  expect(phone.say('read them')).toMatch(/2 more\. Say next to hear them\.$/);
  expect(phone.say('next')).toMatch(/^Six\. From Friend\..*Seven\..*That's all of Social\./);
  expect(phone.say('next')).toMatch(/^Promotions, 1 mail/);
});

test('silence while sorting is prompted once, then it stops', () => {
  const phone = new Phone(mails('promotions', 'Amazon'));
  phone.say('sort my mail');
  expect(phone.say(null)).toMatch(/^Delete, archive/);
  expect(phone.ended).toBe(false);
  expect(phone.say(null)).toBe("I'll stop here.");
  expect(phone.ended).toBe(true);
});

test('overview, summaries and deadlines', () => {
  const [exam, bank] = mails('primary', 'Exam', 'Bank');
  const phone = new Phone([exam, bank], {
    summaries: new Map([[mailKey(exam), 'Fees are due']]),
    deadlines: new Map([
      [mailKey(exam), { at: NOW + 24 * 3600_000, hasTime: false }],
      [mailKey(bank), { at: NOW - 1, hasTime: true }],
    ]),
  });
  expect(phone.say("what's new")).toBe('You have 2 unread mails. 2 in Primary. Say sort my mail to go through them.');
  expect(phone.say('any deadlines')).toBe('1 mail with a deadline. One. From Exam. Fees are due. Deadline: tomorrow.');
  expect(phone.say('delete these')).toMatch(/^Which group/);
  expect(phone.say('delete the first one')).toMatch(/^Move the mail from Exam/);
  expect(new Phone([]).say('sort my mail')).toBe('You have no unread mails.');
});

test('says what is in a mail when asked by sender, also for names it hears as other words', () => {
  const phone = new Phone([...mails('primary', 'College', 'Flipkart'), ...mails('promotions', 'Amazon', 'Amazon')]);
  const [, flipkart, first, second] = phone.all;
  const details = `From Flipkart. ${flipkart.subject}. ${flipkart.snippet}.`;
  for (const heard of ["what's in the mail from flip cart", 'what does flip cart say', 'read flip cart', 'flip cart']) {
    expect(phone.say(heard)).toBe(details);
  }
  expect(phone.say('delete it')).toMatch(/^Move the mail from Flipkart/);
  phone.say('no');
  expect(phone.say('any mail from amazon')).toBe(
    `Amazon, 2 mails. One. From Amazon. ${first.subject}. Two. From Amazon. ${second.subject}. That's all of Amazon.`,
  );
  expect(phone.say('read number two')).toBe(`From Amazon. ${second.subject}. ${second.snippet}.`);
});

test('a name it did not catch can be given as a number', () => {
  const phone = new Phone(mails('promotions', 'Amazon', 'Swiggy'));
  expect(phone.say("what's in the mail from [unk]")).toBe(
    "Sorry, I didn't catch whose mail you mean. The senders are: one, Amazon; two, Swiggy. Say, for example: read number one.",
  );
  expect(phone.say('read number two')).toMatch(/^From Swiggy\./);
});

test('asking about one sender never changes what "these" means without saying so', () => {
  const phone = new Phone([...mails('updates', 'Bank'), ...mails('promotions', 'Amazon', 'Amazon')]);
  phone.say('read promotions');
  phone.say('any mail from amazon');
  expect(phone.say('delete these')).toMatch(/^Which group/);
  phone.say('sort my mail');
  expect(phone.say('any mail from amazon')).toMatch(/That's all of Amazon\. Back to Updates\. What should I do with them\?$/);
  expect(phone.say('delete these')).toMatch(/^Move the mail from Bank/);
});

test('commands worked out by the model: topics and dates narrow a change down', () => {
  const [exam, fee, sale] = mails('primary', 'College', 'College', 'Amazon');
  exam.subject = 'Exam timetable';
  fee.subject = 'Exam fee';
  const phone = new Phone([exam, fee, sale]);
  const about = (...words: string[]) => ({ about: words, period: null });
  const ask = (command: Parameters<typeof respond>[0]) => {
    const reply = respond(command, phone.talk, phone.inbox, NOW);
    phone.talk = reply.talk;
    return reply.lines.join(' ');
  };
  const trash = (filter: Filter) =>
    ask({ kind: 'act', action: 'trash', target: { category: null, number: null, sender: null, plural: true, filter }, except: null });

  expect(ask({ kind: 'find', category: null, sender: null, filter: about('fee') })).toMatch(/^From College\. Exam fee\./);
  expect(ask({ kind: 'find', category: null, sender: null, filter: about('cricket') })).toBe("I didn't find any unread mails about cricket.");
  expect(trash(about('exams'))).toBe("Move 2 unread mails about exams to Trash? That's 2 from College. Yes or no?");
  phone.say('no');
  // For a change, every word has to fit.
  expect(trash(about('exam', 'cricket'))).toBe("I didn't find any mails about exam cricket.");
  phone.talk = NEW_TALK;
  const old = { about: [], period: { after: null, before: fee.receivedAt, label: 'older than 7 days' } };
  expect(trash(old)).toMatch(/^Move the mail from Amazon/);
  expect(phone.done).toEqual([]);
});

test('a question is only answered by plain words, never by the model', () => {
  const phone = new Phone(mails('promotions', 'Amazon', 'Swiggy'));
  phone.say('delete promotions');
  const reply = respond({ kind: 'yes' }, phone.talk, phone.inbox, NOW);
  expect(reply.effect).toBeUndefined();
});

test('with several accounts, it says how the mails are spread', () => {
  const [one, two, three] = mails('promotions', 'Amazon', 'Amazon', 'Swiggy');
  one.account = two.account = 'me@gmail.com';
  three.account = 'college@x.ac.in';
  const phone = new Phone([one, two, three]);
  expect(phone.say("what's new")).toContain('2 for me, 1 for college.');
  expect(phone.say('delete promotions')).toContain('They are in 2 accounts.');
  phone.say('no');
  expect(phone.say('delete all except swiggy')).not.toContain('accounts');
});

describe('one account at a time', () => {
  const home = { provider: 'gmail' as const, account: 'me@gmail.com' };
  const college = { provider: 'gmail' as const, account: 'rk@abc.ac.in' };
  const at = (where: typeof home, list: MailSummary[]) => list.map((m) => ({ ...m, ...where }));
  const phoneWith = (...list: MailSummary[]) => new Phone(list, { accounts: [home, college] });

  test('delete only this mail of this account', () => {
    const mine = at(home, mails('promotions', 'Amazon', 'Swiggy'));
    const theirs = at(college, mails('promotions', 'Amazon', 'Library'));
    const phone = phoneWith(...mine, ...theirs);
    phone.say('read promotions');
    phone.say('read the third one');
    expect(phone.say('delete only this mail of this account')).toBe(
      `Move the mail from Amazon, Subject ${theirs[0].id}, in your rk account, to Trash? Yes or no?`,
    );
    phone.say('yes');
    expect(phone.done).toEqual([{ action: 'trash', ids: [theirs[0].id] }]);
  });

  test('"this mail" is never a whole group', () => {
    const phone = phoneWith(...at(home, mails('promotions', 'Amazon', 'Swiggy')));
    expect(phone.say('delete only this mail of this account')).toContain('Which mail do you mean?');
    phone.say('read promotions');
    expect(phone.say('delete only this mail of this account')).toContain('Which mail do you mean?');
    expect(phone.talk.question).toBeNull();
  });

  test('a mail in another account than the one named is left alone', () => {
    const phone = phoneWith(...at(home, mails('promotions', 'Amazon')), ...at(college, mails('updates', 'Library')));
    phone.say('read the mail from amazon');
    expect(phone.say('delete this mail from my college account')).toBe('That mail is in your me account, so I changed nothing.');
    expect(phone.talk.question).toBeNull();
  });

  test('a group, a sender or everything in one account', () => {
    const mine = at(home, mails('promotions', 'Amazon', 'Swiggy'));
    const theirs = at(college, mails('promotions', 'Amazon', 'Library'));
    const notes = at(college, mails('updates', 'Library'));
    const phone = phoneWith(...mine, ...theirs, ...notes);
    expect(phone.say("what's in my college account")).toContain('You have 3 unread mails in your rk account. ');
    expect(phone.say('delete everything in my college account')).toContain('Move 3 unread mails in your rk account to Trash?');
    phone.say('no');
    expect(phone.say('archive promotions in my college account')).toContain('Archive 2 Promotions mails in your rk account?');
    phone.say('no');
    // "These" are still the ones in that account; a new command is about all of them again.
    expect(phone.say('delete these')).toContain('Move 2 Promotions mails in your rk account to Trash?');
    phone.say('no');
    expect(phone.say('delete promotions from all accounts')).toContain('Move 4 Promotions mails to Trash?');
    phone.say('no');
    expect(phone.say("what's new")).toContain('You have 5 unread mails.');
  });

  test('an unclear account changes nothing', () => {
    const phone = phoneWith(...at(home, mails('promotions', 'Amazon')), ...at(college, mails('promotions', 'Library')));
    const asked = "I'm not sure which account you mean, so I changed nothing. Your accounts are: one, me; two, rk.";
    expect(phone.say('delete promotions in my office account')).toContain(asked);
    expect(phone.say('delete promotions in this account')).toContain(asked);
    const given = { kind: 'act', action: 'trash', except: null, where: 'unknown' } as const;
    const target = { category: 'promotions', number: null, sender: null, plural: true } as const;
    expect(respond({ ...given, target }, phone.talk, phone.inbox).talk.question).toBeNull();
  });

  test('sorting one account, and one account while sorting all', () => {
    const mine = at(home, mails('promotions', 'Amazon', 'Swiggy'));
    const theirs = at(college, mails('promotions', 'Library'));
    const notes = at(home, mails('updates', 'Bank'));
    const one = phoneWith(...mine, ...theirs, ...notes);
    expect(one.say('sort my college account')).toContain('Promotions, 1 mail: 1 from Library.');
    one.say('delete all');
    expect(one.say('yes')).toContain('That was the last group.');
    expect(one.done).toEqual([{ action: 'trash', ids: ids(theirs) }]);
    expect(one.say('sort my mail')).toContain('Updates, 1 mail');

    const all = phoneWith(...mine, ...theirs);
    all.say('sort my mail');
    all.say('delete all in my college account');
    // The rest of the group is still to be decided on.
    expect(all.say('yes')).toContain('2 left in Promotions.');
    expect(all.say('delete all')).toContain('Move 2 Promotions mails to Trash?');
  });
});
