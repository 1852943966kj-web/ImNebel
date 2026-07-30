export const DASHBOARD_FILTER_OPTION_CONCURRENCY = 3;

export type BoundedAsyncScheduler = {
  schedule<T>(task: () => Promise<T>): Promise<T>;
};

type PendingAsyncTask = {
  task: () => Promise<unknown>;
  resolve: (value: unknown) => void;
  reject: (reason?: unknown) => void;
};

function assertConcurrency(concurrency: number) {
  if (!Number.isInteger(concurrency) || concurrency < 1) {
    throw new RangeError('concurrency must be a positive integer');
  }
}

export function createBoundedAsyncScheduler(concurrency: number): BoundedAsyncScheduler {
  assertConcurrency(concurrency);
  const pending: PendingAsyncTask[] = [];
  let active = 0;

  const drain = () => {
    while (active < concurrency && pending.length > 0) {
      const next = pending.shift();
      if (!next) return;
      active += 1;
      Promise.resolve()
        .then(next.task)
        .then(next.resolve, next.reject)
        .finally(() => {
          active -= 1;
          drain();
        });
    }
  };

  return {
    schedule<T>(task: () => Promise<T>): Promise<T> {
      return new Promise<T>((resolve, reject) => {
        pending.push({
          task,
          resolve: (value) => resolve(value as T),
          reject,
        });
        drain();
      });
    },
  };
}

export async function runBoundedAsyncPool<T>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<void>,
): Promise<void> {
  assertConcurrency(concurrency);
  if (items.length === 0) return;

  let nextIndex = 0;
  const runNext = async () => {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      await worker(items[index], index);
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, () => runNext()),
  );
}
