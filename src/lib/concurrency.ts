/**
 * Wrap an async function so calls that overlap share one run instead of starting
 * their own. Once that run settles, the next call starts a fresh one.
 */
export function singleFlight<T>(fn: () => Promise<T>): () => Promise<T> {
  let inflight: Promise<T> | null = null;
  return () => {
    inflight ??= fn().finally(() => {
      inflight = null;
    });
    return inflight;
  };
}

/**
 * Runs tasks one at a time, in the order they were queued. A task queued under a
 * key that is already waiting or running shares that run instead of repeating it.
 */
export class SerialQueue {
  private tail: Promise<unknown> = Promise.resolve();
  private readonly pending = new Map<string, Promise<unknown>>();

  run<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const existing = this.pending.get(key);
    if (existing) return existing as Promise<T>;

    const task = this.tail.then(fn);
    this.tail = task.catch(() => undefined);
    this.pending.set(key, task);
    task.then(
      () => this.pending.delete(key),
      () => this.pending.delete(key),
    );
    return task;
  }

  /** Resolves once every task queued so far has finished, whether it succeeded or not. */
  idle(): Promise<void> {
    return this.tail.then(() => undefined);
  }
}
