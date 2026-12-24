// What TypeScript 7.1 does not declare yet

import "./text.d.ts";

/** What becomes of the values of an iterator that has fewer than one window takes. */
type UndersizedWindow = "allow-partial" | "only-full";

declare global {
  interface IteratorObject<T, TReturn, TNext> {
    /**
     * Creates an iterator of the arrays of `windowSize` values that stand next to each other, each a new one.
     *
     * @param undersized With `"allow-partial"`, an iterator that has fewer values gives them as one shorter array.
     */
    windows(windowSize: number, undersized?: UndersizedWindow): IteratorObject<T[], undefined, unknown>;
  }

  interface Atomics {
    /** Tells the processor that the code waits in a loop; `iterationNumber` says for how many rounds already. */
    pause(iterationNumber?: number): void;
  }
}
