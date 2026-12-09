// The registry a session publishes, made for a test that swaps
import { createHandles } from "#runtime/live/handles/registry.cjs";
import { OPERATIONS_SLOT } from "#runtime/live/invocations.cjs";
import { createOperations } from "#runtime/live/operations.cjs";
import { createGenerationClock } from "#runtime/relay/generation-clock.cjs";
import { createStore } from "#runtime/swap/kernel.cjs";

/** Publishes a new one in the slot, and returns it. */
export function publishSessionRegistry() {
  const store = createStore();
  const registry = createOperations({
    store,
    handles: createHandles({
      store,
      clock: createGenerationClock(store),
      currentScope: () => undefined,
      resetContext: () => undefined
    })
  });
  Object.assign(globalThis, { [OPERATIONS_SLOT]: registry });
  return registry;
}
