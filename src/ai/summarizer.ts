import type { LlamaContext } from 'llama.rn';

import { SerialQueue } from '../lib/concurrency';
import { buildSummaryMessages, cleanSummary } from './prompt';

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
    // Short prompts and one-line answers: a small context keeps memory use low.
    n_ctx: 1024,
    // CPU only. GPU offload works on some Qualcomm phones but not all; keep it predictable.
    n_gpu_layers: 0,
    use_mmap: true,
    use_mlock: false,
  })
    .then((ctx) => {
      context = ctx;
      return ctx;
    })
    .finally(() => {
      loading = null;
    });
  return loading;
}

/** One-line summary of a mail, written on the phone. Null if the model gave nothing usable. */
export function summarize(
  modelUri: string,
  mail: { fromName: string; subject: string },
  text: string,
): Promise<string | null> {
  return jobs.run(`summary-${jobCount++}`, async () => {
    const ctx = await loadContext(modelUri);
    const result = await ctx.completion({
      messages: buildSummaryMessages(mail, text),
      n_predict: 48,
      temperature: 0.2,
      top_p: 0.9,
      stop: ['<end_of_turn>', '<eos>', '\n\n'],
    });
    return cleanSummary(result.text);
  });
}

/** Free the model's memory (e.g. when the app goes to the background). */
export async function releaseModel(): Promise<void> {
  const current = context;
  context = null;
  contextPath = null;
  if (current) await current.release();
}
