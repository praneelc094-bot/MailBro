import { listen, prepareListening, releaseListening } from './listen';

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

beforeEach(async () => {
  jest.useFakeTimers();
  await releaseListening();
  jest.clearAllMocks();
});
afterEach(() => jest.useRealTimers());

test('gives what was said and lets go of the microphone', async () => {
  const partials: string[] = [];
  const session = await listen(['next', '[unk]'], (t) => partials.push(t));
  expect(mockVosk.start).toHaveBeenCalledWith({ grammar: ['next', '[unk]'] });
  mockVosk.stop.mockClear();
  mockHandlers.partial?.('ne');
  mockHandlers.result?.('next');
  expect(await session.heard).toBe('next');
  expect(partials).toEqual(['ne']);
  expect(mockVosk.stop).toHaveBeenCalledTimes(1);
  expect(mockHandlers).toEqual({ result: undefined, partial: undefined, error: undefined });
});

test('gives up after silence, but not while words keep coming', async () => {
  const session = await listen(['next'], () => undefined);
  jest.advanceTimersByTime(5000);
  mockHandlers.partial?.('read');
  jest.advanceTimersByTime(5000);
  expect(mockHandlers.result).toBeDefined();
  jest.advanceTimersByTime(1000);
  expect(await session.heard).toBe('read');

  const quiet = await listen(['next'], () => undefined);
  jest.advanceTimersByTime(6000);
  expect(await quiet.heard).toBeNull();
});

test('finishing early uses what was heard so far', async () => {
  const session = await listen(['next'], () => undefined);
  mockHandlers.partial?.('next');
  session.finish();
  expect(await session.heard).toBe('next');
});

test('problems are explained, and trying again works', async () => {
  mockVosk.loadModel.mockRejectedValueOnce(new Error('missing'));
  await expect(prepareListening()).rejects.toThrow(/speech model/);
  mockVosk.start.mockRejectedValueOnce(new Error('busy'));
  await expect(listen(['next'], () => undefined)).rejects.toThrow(/start listening/);
  const session = await listen(['next'], () => undefined);
  mockHandlers.error?.('gone');
  await expect(session.heard).rejects.toThrow(/microphone stopped/);
});
