// What an entrypoint hands from one hot swap to the next. A swap deactivates the running version and activates the new
// one in the same extension host, so anything only held in a module is lost unless it is kept here

declare global {
  // The one thing every version of the modules shares
  var vscodeSvelteSwapMemory: Map<string, unknown> | undefined;
}

/**
 * A place that outlives hot swaps, under `name`. Keep plain data in `deactivate` or a disposable, and take it in
 * `activate`; what comes back was written by an earlier version of the code, so check it. In a built extension there
 * are no swaps, and nothing is ever there to take.
 */
export function swapMemory(name: string) {
  const values = (globalThis.vscodeSvelteSwapMemory ??= new Map<string, unknown>());
  return {
    keep(value: unknown) {
      values.set(name, value);
    },
    /** What was kept, once. */
    take() {
      const value = values.get(name);
      values.delete(name);
      return value;
    }
  };
}
