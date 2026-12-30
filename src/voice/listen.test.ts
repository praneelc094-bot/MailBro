type Handler = (value: string) => void;
const mockHandlers: Record<string, Handler | undefined> = {};
const mockOn = (name: string) => (handler: Handler) => {
  mockHandlers[name] = handler;
  return { remove: () => (mockHandlers[name] = undefined) };
};
const mockVosk = {
  loadModel: jest.fn(async () => undefined),
  unload: jest.fn(),
  start: jest.fn(async () => undefined),
  stop: jest.fn(),
  onResult: mockOn('result'),
  onPartialResult: mockOn('partial'),
  onError: mockOn('error'),
};
jest.mock('react-native-vosk', () => mockVosk);

type Status = { state: string; language: string | null; downloadable: string | null };
let mockStatus: Status;
const mockPhone = {
  status: jest.fn(async () => mockStatus),
  download: jest.fn(async () => true),
  listen: jest.fn(async (): Promise<string[]> => []),
  finish: jest.fn(),
  addListener: (name: string, handler: (event: { text: string }) => void) =>
    mockOn(name)((text) => handler({ text })),
};
jest.mock('expo', () => ({ requireOptionalNativeModule: () => mockPhone }));

// Not an import: those run first, before the stand-ins above exist.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { downloadLanguage, listen, prepareListening, releaseListening } = require('./listen') as typeof import('./listen');

const READY: Status = { state: 'ready', language: 'en-IN', downloadable: null };
const MISSING: Status = { state: 'missing', language: null, downloadable: null };
/** Let everything that is already settled run on. */
const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

beforeEach(async () => {
  jest.useFakeTimers();
  mockStatus = MISSING;
  await releaseListening();
  jest.clearAllMocks();
});
afterEach(() => jest.useRealTimers());

test('gives what was said and lets go of the microphone', async () => {
  const partials: string[] = [];
  const session = await listen(['next', '[unk]'], [], (t) => partials.push(t));
  expect(mockVosk.start).toHaveBeenCalledWith({ grammar: ['next', '[unk]'] });
  mockVosk.stop.mockClear();
  mockHandlers.partial?.('ne');
  mockHandlers.result?.('next');
  expect(await session.heard).toEqual({ said: ['next'], free: false });
  expect(partials).toEqual(['ne']);
  expect(mockVosk.stop).toHaveBeenCalledTimes(1);
  expect(mockHandlers).toEqual({ result: undefined, partial: undefined, error: undefined });
});

test('gives up after silence, but not while words keep coming', async () => {
  const session = await listen(['next'], [], () => undefined);
  jest.advanceTimersByTime(5000);
  mockHandlers.partial?.('read');
  jest.advanceTimersByTime(5000);
  expect(mockHandlers.result).toBeDefined();
  jest.advanceTimersByTime(1000);
  expect(await session.heard).toEqual({ said: ['read'], free: false });

  const quiet = await listen(['next'], [], () => undefined);
  jest.advanceTimersByTime(6000);
  expect(await quiet.heard).toBeNull();
});

test('finishing early uses what was heard so far', async () => {
  const session = await listen(['next'], [], () => undefined);
  mockHandlers.partial?.('next');
  session.finish();
  expect(await session.heard).toEqual({ said: ['next'], free: false });
});

test('problems are explained, and trying again works', async () => {
  mockVosk.loadModel.mockRejectedValueOnce(new Error('missing'));
  await expect(prepareListening()).rejects.toThrow(/speech model/);
  mockVosk.start.mockRejectedValueOnce(new Error('busy'));
  await expect(listen(['next'], [], () => undefined)).rejects.toThrow(/start listening/);
  const session = await listen(['next'], [], () => undefined);
  mockHandlers.error?.('gone');
  await expect(session.heard).rejects.toThrow(/microphone stopped/);
});

test("the phone's own engine hears any words, and Vosk stays unloaded", async () => {
  mockStatus = READY;
  mockPhone.listen.mockResolvedValueOnce(['Get rid of Flipkart', 'get rid of flip card']);
  const session = await listen(['next'], ['Flipkart'], () => undefined);
  expect(mockPhone.listen).toHaveBeenCalledWith('en-IN', ['Flipkart']);
  expect(await session.heard).toEqual({ said: ['Get rid of Flipkart', 'get rid of flip card'], free: true });
  expect(mockVosk.loadModel).not.toHaveBeenCalled();
  expect(mockHandlers.onPartial).toBeUndefined();
});

test("the phone's engine is stopped after silence, but not while words keep coming", async () => {
  mockStatus = READY;
  let answer!: (said: string[]) => void;
  mockPhone.listen.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  const partials: string[] = [];
  const session = await listen(['next'], [], (t) => partials.push(t));
  jest.advanceTimersByTime(5000);
  mockHandlers.onPartial?.('what came');
  jest.advanceTimersByTime(5000);
  expect(mockPhone.finish).not.toHaveBeenCalled();
  jest.advanceTimersByTime(1000);
  expect(mockPhone.finish).toHaveBeenCalledTimes(1);
  answer([]);
  expect(await session.heard).toBeNull();
  expect(partials).toEqual(['what came']);
});

test("if the phone's engine fails, Vosk takes over at once and stays", async () => {
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  mockStatus = READY;
  mockPhone.listen.mockRejectedValueOnce(new Error('error 13'));
  const session = await listen(['next'], [], () => undefined);
  await flush();
  expect(mockVosk.start).toHaveBeenCalledWith({ grammar: ['next'] });
  mockHandlers.result?.('next');
  expect(await session.heard).toEqual({ said: ['next'], free: false });
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('error 13'));
  await listen(['next'], [], () => undefined);
  expect(mockPhone.listen).toHaveBeenCalledTimes(1);
  warn.mockRestore();
});

test('after a download, the engine is looked at again', async () => {
  mockStatus = { state: 'downloadable', language: null, downloadable: 'en-IN' };
  await prepareListening();
  expect(mockVosk.loadModel).toHaveBeenCalled();
  expect(await downloadLanguage('en-IN', () => undefined)).toBe(true);
  mockStatus = READY;
  await listen(['next'], [], () => undefined);
  expect(mockPhone.listen).toHaveBeenCalledTimes(1);
});
