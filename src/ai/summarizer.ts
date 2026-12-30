import type { LlamaContext } from 'llama.rn';

import { SerialQueue } from '../lib/concurrency';
import { buildCommandMessages, commandSchema, parseRequest, type Request } from './commandPrompt';
import { buildSummaryMessages, cleanSummary, type ChatMessage } from './prompt';

/** Tokens the model can hold: the prompt plus its answer. Small keeps memory use low. */
const CONTEXT_TOKENS = 1024;
const ANSWER_TOKENS = 48;

/** How much of a mail to use, in characters; the next one is tried if it's too many tokens. */
const TEXT_SIZES = [1200, 600, 300, 75];

/** The model was unloaded before it finished (e.g. the app left the screen). Safe to try again. */
export class SummaryInterrupted extends Error {
  constructor() {
    super('The summary was interrupted.');
    this.name = 'SummaryInterrupted';
  }
}

let context: LlamaContext | null = null;
let contextPath: string | null = null;
let loading: Promise<LlamaContext> | null = null;

/** The model only does one thing at a time; every request waits its turn here. */
const jobs = new SerialQueue();
let jobCount = 0;

/** Load the model into memory (a few seconds), or reuse it if already loaded. */
async function loadContext(modelUri: string): Promise<LlamaContext> {
  if (context && contextPath === modelUri) return context;
  if (loading && contextPath === modelUri) return loading;

  await releaseModel();
  contextPath = modelUri;
  // Loaded on first use, so builds without llama.rn's native code never touch it.
  const { initLlama } = await import('llama.rn');
  loading = initLlama({
    model: modelUri,
    n_ctx: CONTEXT_TOKENS,
    // CPU only. GPU offload works on some Qualcomm phones but not all; keep it predictable.
    n_gpu_layers: 0,
    use_mmap: true,
    use_mlock: false,
  })
    .then(async (ctx) => {
      if (contextPath !== modelUri) {
        // Released while it was still loading.
        await ctx.release();
        throw new SummaryInterrupted();
      }
      context = ctx;
      return ctx;
    })
    .finally(() => {
      loading = null;
    });
  return loading;
}

/**
 * The prompt for a mail, using as much of its text as fits. Characters say little
 * about tokens (an emoji or a Hindi letter can take several), so count them: the
 * model refuses a prompt that is too long. Null if even the shortest doesn't fit.
 */
async function fitPrompt(
  ctx: LlamaContext,
  mail: { fromName: string; subject: string },
  text: string,
): Promise<ChatMessage[] | null> {
  for (const maxChars of TEXT_SIZES) {
    const messages = buildSummaryMessages(mail, text, maxChars);
    const { prompt } = await ctx.getFormattedChat(messages);
    const { tokens } = await ctx.tokenize(prompt);
    if (tokens.length + ANSWER_TOKENS < CONTEXT_TOKENS) return messages;
  }
  return null;
}

/**
 * One-line summary of a mail, written on the phone. Null if the model gave nothing
 * usable. Throws SummaryInterrupted if the model was unloaded meanwhile.
 */
export function summarize(
  modelUri: string,
  mail: { fromName: string; subject: string },
  text: string,
): Promise<string | null> {
  return jobs.run(`summary-${jobCount++}`, async () => {
    const ctx = await loadContext(modelUri);
    try {
      const messages = await fitPrompt(ctx, mail, text);
      if (!messages) return null;
      const result = await ctx.completion({
        messages,
        n_predict: ANSWER_TOKENS,
        temperature: 0.2,
        top_p: 0.9,
        stop: ['<end_of_turn>', '<eos>', '\n\n'],
      });
      // Unloading makes the model stop early and return half a sentence.
      if (result.interrupted || context !== ctx) throw new SummaryInterrupted();
      return cleanSummary(result.text);
    } catch (error) {
      if (context !== ctx) throw new SummaryInterrupted();
      throw error;
    }
  });
}

/** How many senders to tell the model about; fewer are tried if that's too many tokens. */
const SENDER_COUNTS = [30, 12, 4];
const COMMAND_TOKENS = 90;

/**
 * What the user wants, in the model's opinion. Null if it can't tell. `senders` are
 * the names it can choose from, the most likely ones first.
 */
export function interpretRequest(
  modelUri: string,
  said: string,
  perhaps: string,
  senders: string[],
): Promise<Request | null> {
  return jobs.run(`command-${jobCount++}`, async () => {
    const ctx = await loadContext(modelUri);
    for (const count of SENDER_COUNTS) {
      const names = senders.slice(0, count);
      const messages = buildCommandMessages(said, perhaps, names);
      const { prompt } = await ctx.getFormattedChat(messages);
      const { tokens } = await ctx.tokenize(prompt);
      if (tokens.length + COMMAND_TOKENS >= CONTEXT_TOKENS) continue;
      const result = await ctx.completion({
        messages,
        n_predict: COMMAND_TOKENS,
        temperature: 0,
        response_format: { type: 'json_schema', json_schema: { strict: true, schema: commandSchema(names) } },
        stop: ['<end_of_turn>', '<eos>'],
      });
      return result.interrupted || context !== ctx ? null : parseRequest(result.text, names);
    }
    return null;
  });
}

/** Free the model's memory (e.g. when the app goes to the background). */
export async function releaseModel(): Promise<void> {
  const current = context;
  context = null;
  contextPath = null;
  if (current) await current.release();
}
