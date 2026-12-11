/**
 * Runs an async worker across items with a bounded number of concurrent promises.
 */
export async function mapWithConcurrency<TInput, TOutput>(
  items: readonly TInput[],
  concurrency: number,
  worker: (item: TInput) => Promise<TOutput>,
): Promise<TOutput[]> {
  if (items.length === 0) {
    return [];
  }

  const results = Array.from<TOutput>({ length: items.length });
  let cursor = 0;

  async function runWorker(): Promise<void> {
    while (cursor < items.length) {
      const index = cursor++;
      results[index] = await worker(items[index]);
    }
  }

  const workerCount = Math.min(Math.max(1, concurrency), items.length);
  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  return results;
}

/**
 * Fetches page numbers sequentially in parallel batches of size `batchSize`.
 */
export async function fetchPagesInBatches<T>(
  pages: readonly number[],
  batchSize: number,
  fetcher: (page: number) => Promise<T>,
): Promise<T[]> {
  const results: T[] = [];
  const step = Math.max(1, batchSize);
  for (let i = 0; i < pages.length; i += step) {
    const chunk = pages.slice(i, i + step);
    const chunkResults = await Promise.all(chunk.map((page) => fetcher(page)));
    results.push(...chunkResults);
  }
  return results;
}
