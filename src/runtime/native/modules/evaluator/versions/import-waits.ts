// Which module waits for which, across the imports under way. One load knows a cycle by the modules it came through, but
// two at the same time (`Promise.all([import("./a.ts"), import("./b.ts")])`) may each start one end of it, and then wait
// for each other for good. ES modules run the first load's modules before the second's, and so does what is let go here

/** A module that runs, as the others wait for it. */
export interface Waiter {
  /** The number of the load that started it: a lower one was asked for first. */
  load: number;
  /** Its number among all that started. */
  start: number;
  /** Its imports that have not run. */
  waits: Set<Wait>;
}

interface Wait {
  from: Waiter;
  to: Waiter;
  letGo: () => void;
}

/** The waits that lead from one module to another; none when it does not wait for that one. */
function pathOf({ from, to }: { from: Waiter; to: Waiter }) {
  const visited = new Set([from]);
  const paths: Wait[][] = [...from.waits].map(wait => [wait]);
  for (const path of paths) {
    const next = path.at(-1)?.to;
    if (next === to) {
      return path;
    }

    if (next !== undefined && !visited.has(next)) {
      visited.add(next);
      paths.push(...[...next.waits].map(wait => [...path, wait]));
    }
  }
  return [];
}

function isEarlier({ one, other }: { one: Waiter; other: Waiter }) {
  return one.load === other.load ? one.start < other.start : one.load < other.load;
}

/** Lets go of the import that closes a cycle: the one of the module that the first load reached first. */
function openCycle(cycle: readonly [Wait, ...Wait[]]) {
  let [closing] = cycle;
  for (const wait of cycle) {
    const isFirst = isEarlier({
      one: wait.to,
      other: closing.to
    });
    if (isFirst) {
      closing = wait;
    }
  }

  closing.from.waits.delete(closing);
  closing.letGo();
  return closing;
}

/**
 * Has `from` wait for `to`, which `done` tells the end of. The answer also ends when the two would wait for each other
 * and the import is the one that finds the exports as they are.
 *
 * @example
 * await waitFor({ from: importer, to: imported, done: imported.done });
 */
export function waitFor({ from, to, done }: { from: Waiter; to: Waiter; done: Promise<unknown> }) {
  const { promise: opened, resolve } = Promise.withResolvers<void>();
  const wait: Wait = {
    from,
    to,
    letGo: resolve
  };
  for (let isOpen = false; !isOpen;) {
    const back = pathOf({
      from: to,
      to: from
    });
    isOpen = back.length === 0 || openCycle([wait, ...back]) === wait;

    if (back.length === 0) {
      from.waits.add(wait);
    }
  }

  const isOver = done.finally(() => from.waits.delete(wait));
  return Promise.race([isOver, opened]);
}
