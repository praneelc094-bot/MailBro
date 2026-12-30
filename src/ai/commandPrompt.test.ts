import { buildCommandMessages, commandSchema, parseRequest } from './commandPrompt';

const senders = ['Amazon', 'Exam "Cell"'];

test('reads a proper answer', () => {
  expect(parseRequest('{"do":"delete","group":"promotions","sender":"none","keep":"Amazon","about":""}', senders)).toEqual({
    do: 'delete',
    group: 'promotions',
    sender: null,
    keep: 'Amazon',
    about: '',
  });
});

test('refuses or drops what was not on offer', () => {
  for (const raw of ['', 'delete it', '{"do":"explode"}', '{"do":']) expect(parseRequest(raw, senders)).toBeNull();
  expect(parseRequest('{"do":"read","group":"spam","sender":"Myntra","about":"none"}', senders)).toEqual({
    do: 'read',
    group: null,
    sender: null,
    keep: null,
    about: '',
  });
});

test('the examples in the prompt are valid answers themselves', () => {
  const [system, user] = buildCommandMessages('bin the offers', 'been the offers', senders);
  const answers = system.content.split('\n').filter((line) => line.startsWith('{'));
  expect(answers.length).toBeGreaterThan(2);
  for (const answer of answers) expect(parseRequest(answer, ['LinkedIn'])).not.toBeNull();
  expect(user.content).toBe('Senders: Amazon, Exam "Cell"\nUser: bin the offers\n(perhaps: been the offers)');
  expect(commandSchema(senders)).toMatchObject({ properties: { sender: { enum: ['none', 'Amazon', 'Exam "Cell"'] } } });
});
