// Notes a handle so that its owner's end ends it, unless the code handed it on to its next version

import { isInCall } from "#runtime/live/operations/invocations.ts";
import { lazyGuard } from "#runtime/shared/zod/guard.ts";

import { isKeptOverSwaps } from "./lasting-handles.ts";
import type { Owner } from "./process-handles.ts";

/** Where a handle is held for the next version of the code, as `swapMemory` keeps it. */
const SWAP_MEMORY = "vscodeSvelteSwapMemory";

const isMemory = lazyGuard(z => z.custom<Map<string, unknown>>(value => value instanceof Map));

/** Whether the code handed it on, or the library keeps it, so it must stay. */
function isHandedOver(handle: unknown) {
  if (isKeptOverSwaps(handle)) {
    return true;
  }

  const kept: unknown = Object.getOwnPropertyDescriptor(globalThis, SWAP_MEMORY)?.value;
  return [...(isMemory(kept) ? kept.values() : [])].some(
    value => value === handle || (typeof value === "object" && value !== null && Object.values(value).includes(handle))
  );
}

/**
 * Notes a handle just made, ended when its owner is unless it was handed over. A connection made while a call into
 * the extension is pending (`isResource`, such as a language server's or a debug adapter's socket) belongs to its
 * session instead: no swap ends it, it ends when it closes or the extension does.
 */
export function note({
  owner,
  handle,
  end,
  isResource = false
}: {
  owner: Owner;
  handle: unknown;
  end: () => unknown;
  isResource?: boolean;
}) {
  owner.own({
    isResource: isResource && isInCall(),
    handle,
    cancel() {
      if (isHandedOver(handle)) {
        return;
      }

      try {
        end();
      } catch {
        // Ended by itself already
      }
    }
  });
}
