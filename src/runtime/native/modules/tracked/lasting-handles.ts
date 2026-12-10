import { processWide } from "#runtime/shared/process-wide.ts";

// The handles the library itself keeps across hot swaps, such as a device page's server: no generation's end closes
// them. The library's modules add them to the set, which they share with this one by its symbol

const LASTING_HANDLES = Symbol.for("vscode-svelte.lasting-handles");

function isHandleSet(value: unknown): value is WeakSet<object> {
  return value instanceof WeakSet;
}

function lastingHandles() {
  return processWide({
    key: LASTING_HANDLES,
    is: isHandleSet,
    create: () => new WeakSet<object>()
  });
}

/** Whether a handle was marked to outlive the module that created it. */
export function isKeptOverSwaps(handle: unknown) {
  return typeof handle === "object" && handle !== null && lastingHandles().has(handle);
}
