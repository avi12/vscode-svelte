// The runtime runs from a folder that has no packages of its own, so each host hands it zod before anything is
// checked. It is kept on the global object, which every version of the swapped modules shares
import type * as mini from "zod/mini";

declare global {
  var vscodeSvelteZod: typeof mini | undefined;
}

/** Hands the runtime the zod that its guards build their schemas with. */
export function provideZod(instance: typeof mini) {
  globalThis.vscodeSvelteZod = instance;
}

/** The zod that was provided. */
export function zod() {
  const provided = globalThis.vscodeSvelteZod;
  if (!provided) {
    throw new Error("The runtime was not given zod");
  }

  return provided;
}
