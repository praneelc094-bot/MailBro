import type { Request } from '../ai/commandPrompt';
import type { MailSummary } from '../mail/types';
import type { Heard } from '../voice/understand';
import type { PopupResult } from '../voice/wake';

/** Everything the phone would have done, in order. */
const mockLog: string[] = [];
const mockPhone = {
  appState: 'background',
  onAppState: (_: string) => {},
  onPopupClosed: () => {},
  wake: async () => {},
  popup: (_: PopupResult) => {},
  /** Say this (null: silence) once it is listening. */
  hear: null as ((heard: Heard | null) => void) | null,
};

// Just enough of React to run the hook once: everything it needs later is kept in refs.
jest.mock('react', () => ({
  useState: (value: unknown) => [value, () => {}],
  useRef: (current: unknown) => ({ current }),
  useCallback: (callback: unknown) => callback,
  useEffect: (effect: () => void) => effect(),
}));
jest.mock('react-native', () => ({
  AppState: {
    get currentState() {
      return mockPhone.appState;
    },
    addEventListener: (_: string, handler: (state: string) => void) => {
      mockPhone.onAppState = handler;
      return { remove: () => {} };
    },
  },
}));
jest.mock('expo-keep-awake', () => ({ activateKeepAwakeAsync: async () => {}, deactivateKeepAwake: async () => {} }));
jest.mock('../voice/listen', () => ({
  askForMicrophone: async () => true,
  prepareListening: async () => {},
  releaseListening: async () => {},
  listen: async () => {
    mockLog.push('listen');
    let finish = () => {};
    const heard = new Promise<Heard | null>((resolve) => {
      mockPhone.hear = resolve;
      finish = () => resolve(null);
    });
    return { heard, finish };
  },
}));
jest.mock('../voice/speak', () => ({
  speak: async (line: string) => void mockLog.push(`speak ${line}`),
  stopSpeaking: async () => void mockLog.push('hush'),
}));
jest.mock('../voice/wake', () => ({
  onWake: (handler: () => Promise<void>) => (mockPhone.wake = handler),
  onPopupClosed: (handler: () => void) => (mockPhone.onPopupClosed = handler),
  pauseWake: async () => {},
  resumeWake: async () => void mockLog.push('wait for Hey Mail'),
  openPopup: () => {
    mockLog.push('popup');
    return new Promise<PopupResult>((resolve) => (mockPhone.popup = resolve));
  },
  updatePopup: (title: string, text: string) => mockLog.push(`popup: ${title} ${text}`),
  closePopup: () => {},
  openApp: async () => {
    mockLog.push('open app');
    mockPhone.appState = 'active';
    mockPhone.onAppState('active');
  },
}));

// Not an import: those run first, before the stand-ins above exist.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { useVoice } = require('./useVoice') as typeof import('./useVoice');

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 80));
const spoken = () => mockLog.filter((entry) => entry.startsWith('speak'));

/** Say this to Vosk, or freely to the phone's own engine. */
async function say(text: string | null, free = false) {
  mockPhone.hear!(text === null ? null : { said: [text], free });
  await settle();
}

const mail: MailSummary = {
  id: '1',
  provider: 'gmail',
  account: 'me',
  fromName: 'Amazon',
  fromAddress: 'a@x.in',
  subject: 'Offer',
  snippet: '',
  receivedAt: 0,
  category: 'promotions',
} as MailSummary;

const perform = jest.fn(async () => true);
const addRule = jest.fn(async () => {});
const interpret = jest.fn(async (): Promise<Request | null> => null);

beforeEach(() => {
  mockLog.length = 0;
  mockPhone.appState = 'background';
  mockPhone.hear = null;
  perform.mockClear();
  addRule.mockClear();
  interpret.mockClear();
  useVoice(
    {
      groups: [{ category: 'promotions', label: 'Promotions', mails: [mail], senders: [{ name: 'Amazon', address: 'a@x.in', count: 1 }] }],
      summaries: new Map(),
      deadlines: new Map(),
    },
    { perform, undoNewest: async () => null, refresh: async () => {}, addRule, turnWakeOff: () => {}, interpret },
  );
});

test('on a locked phone it neither listens nor talks until it is unlocked', async () => {
  void mockPhone.wake();
  await settle();
  expect(mockLog).toEqual(['popup']);
  mockPhone.popup('ready');
  await settle();
  expect(mockLog.slice(1)).toEqual(['listen', expect.stringContaining('popup: Listening…')]);
  expect(spoken()).toEqual([]);
});

test('after a command it opens the app first, and answers there', async () => {
  void mockPhone.wake();
  await settle();
  mockPhone.popup('ready');
  await settle();
  await say("what's new");
  const opened = mockLog.indexOf('open app');
  expect(opened).toBeGreaterThan(0);
  expect(mockLog.findIndex((entry) => entry.startsWith('speak'))).toBeGreaterThan(opened);
  expect(spoken()[0]).toContain('You have 1 unread mail');
});

test.each(['dismissed', 'notAllowed', 'blocked'] as const)('popup %s: it stays silent and waits to be called again', async (result) => {
  const over = mockPhone.wake();
  await settle();
  mockPhone.popup(result);
  await over;
  expect(mockLog).toEqual(['popup', 'wait for Hey Mail']);
});

test('what it does not understand, it asks again in the popup without talking', async () => {
  const over = mockPhone.wake();
  await settle();
  mockPhone.popup('ready');
  await settle();
  await say('[unk]');
  expect(mockLog.at(-1)).toContain("didn't catch that");
  await say(null);
  await over;
  expect(spoken()).toEqual([]);
  expect(mockLog).not.toContain('open app');
  expect(mockLog.at(-1)).toBe('wait for Hey Mail');
});

test('closing the popup ends it', async () => {
  const over = mockPhone.wake();
  await settle();
  mockPhone.popup('ready');
  await settle();
  mockPhone.onPopupClosed();
  await over;
  expect(spoken()).toEqual([]);
  expect(mockLog).toContain('wait for Hey Mail');
});

test('once in the app, leaving it ends the conversation, and an open question changes nothing', async () => {
  const over = mockPhone.wake();
  await settle();
  mockPhone.popup('ready');
  await settle();
  await say('delete promotions');
  expect(spoken().at(-1)).toMatch(/yes or no/i);
  mockPhone.appState = 'background';
  mockPhone.onAppState('background');
  await say('yes');
  await over;
  expect(perform).not.toHaveBeenCalled();
});

test('with the app open there is no popup', async () => {
  mockPhone.appState = 'active';
  void mockPhone.wake();
  await settle();
  expect(mockLog).toEqual(['listen']);
});

const request = (some: Partial<Request>): Request => ({ do: 'other', group: null, sender: null, keep: null, about: '', ...some });

test('free speech goes to the model, in the app, and a change still needs a yes', async () => {
  interpret.mockResolvedValueOnce(request({ do: 'delete', sender: 'Amazon' }));
  void mockPhone.wake();
  await settle();
  mockPhone.popup('ready');
  await settle();
  await say('Throw away whatever Amazon sent me', true);
  expect(interpret).toHaveBeenCalledWith('throw away whatever amazon sent me', '', ['Amazon']);
  expect(mockLog).toContain('open app');
  expect(spoken().at(-1)).toMatch(/yes or no/i);
  expect(perform).not.toHaveBeenCalled();
  await say('yes');
  expect(perform).toHaveBeenCalledWith('trash', [mail]);
});

test('known commands never wait for the model', async () => {
  mockPhone.appState = 'active';
  void mockPhone.wake();
  await settle();
  await say("What's new?", true);
  expect(interpret).not.toHaveBeenCalled();
  expect(spoken()[0]).toContain('You have 1 unread mail');
});

test('when the model fails, nothing is guessed', async () => {
  mockPhone.appState = 'active';
  interpret.mockRejectedValueOnce(new Error('no memory'));
  void mockPhone.wake();
  await settle();
  await say('delete all the ones that look boring', true);
  expect(spoken().join(' ')).toMatch(/didn't catch/);
  expect(spoken().join(' ')).not.toMatch(/yes or no/i);
});

test('it can move a sender to another group', async () => {
  mockPhone.appState = 'active';
  interpret.mockResolvedValueOnce(request({ do: 'move_sender', sender: 'Amazon', group: 'updates' }));
  void mockPhone.wake();
  await settle();
  await say('From now on put Amazon under updates', true);
  expect(addRule).toHaveBeenCalledWith('a@x.in', 'updates');
  expect(spoken().join(' ')).toContain('mail from Amazon now always goes to Updates');
});
