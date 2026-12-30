const mockCalls: string[] = [];
let mockStopped: ((event: { error: string | null }) => void) | null = null;
const mockCall = (name: string, ms: number) => async () => {
  await new Promise((resolve) => setTimeout(resolve, ms));
  mockCalls.push(name);
};
const mockNative = {
  isRunning: () => true,
  start: mockCall('start', 1),
  stop: mockCall('stop', 1),
  pause: mockCall('pause', 20), // freeing the microphone takes a moment
  resume: mockCall('resume', 1),
  selfTest: async () => 0,
  openPopup: async () => 'ready',
  addListener: (_: string, handler: typeof mockStopped) => {
    mockStopped = handler;
    return { remove: () => (mockStopped = null) };
  },
};
jest.mock('expo', () => ({ requireOptionalNativeModule: () => mockNative }));

let mockTask: () => Promise<void>;
jest.mock('react-native', () => ({
  AppRegistry: { registerHeadlessTask: (_: string, make: () => () => Promise<void>) => (mockTask = make()) },
  PermissionsAndroid: {},
  Platform: { Version: 35 },
}));

// Not an import: those run first, before the stand-ins above exist.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { onWake, onWakeStopped, pauseWake, resumeWake } = require('./wake') as typeof import('./wake');

beforeEach(() => {
  mockCalls.length = 0;
  onWake(null);
});

test('ending a conversation at once never leaves it deaf', async () => {
  void pauseWake();
  await resumeWake();
  expect(mockCalls).toEqual(['pause', 'resume']);
});

test('"Hey Mail" keeps its task alive until the conversation is over', async () => {
  onWake(async () => {
    await pauseWake();
    mockCalls.push('talk');
    await resumeWake();
  });
  await mockTask();
  expect(mockCalls.slice(0, 3)).toEqual(['pause', 'talk', 'resume']);
  expect(mockCalls.at(-1)).toBe('resume');
});

test('it listens again when nobody answers, or answering fails', async () => {
  await mockTask();
  expect(mockCalls).toEqual(['resume']);
  onWake(async () => {
    throw new Error('no');
  });
  await mockTask().catch(() => undefined);
  expect(mockCalls).toEqual(['resume', 'resume']);
});

test('it leaves the microphone to a conversation that was already going on', async () => {
  await pauseWake();
  onWake(async () => undefined); // busy: doesn't answer
  await mockTask();
  expect(mockCalls).toEqual(['pause']);
  await resumeWake();
});

test('tells why listening ended', () => {
  const reasons: (string | null)[] = [];
  const unsubscribe = onWakeStopped((reason) => reasons.push(reason));
  mockStopped?.({ error: null });
  mockStopped?.({ error: 'broken' });
  unsubscribe();
  expect(reasons).toEqual([null, 'broken']);
  expect(mockStopped).toBeNull();
});
