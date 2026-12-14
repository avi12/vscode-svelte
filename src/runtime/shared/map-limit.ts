// Runs a task over many items with only a few in flight. An unbounded `Promise.all` over file reads opens every file
// before any read finishes, and a process that holds too many handles (the shared extension host included, which
// then fails every other extension's opens too) answers EMFILE

/** How many tasks run at once: far under the handles a process may hold, enough to keep the disk busy. */
export const DEFAULT_CONCURRENCY = 32;

/**
 * Maps `items` with `run`, at most `limit` at a time; the results are in the order of the items.
 *
 * @example
 * const digests = await mapLimit({ items: files, run: digestOf });
 * @param options.items - What to run over.
 * @param options.run - The task of one item.
 * @param options.limit - How many run at once; 32 when left out.
 * @returns The results, in the order of `items`.
 */
export async function mapLimit<Item, Result>({
  items,
  run,
  limit = DEFAULT_CONCURRENCY
}: {
  items: readonly Item[];
  run: (item: Item) => Promise<Result>;
  limit?: number;
}) {
  const results: Result[] = [];
  // One iterator all workers take from, so each item is run once
  const queue = items.entries();
  async function work() {
    for (const [index, item] of queue) {
      results[index] = await run(item);
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, work));
  return results;
}
