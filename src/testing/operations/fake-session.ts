// `vscode` as the library sees it in a test: with the session's registry, or without, as in a built extension. A test
// calls this before it imports what reads it
import { registerHooks } from "node:module";

import { createHandles } from "#runtime/live/handles/registry.ts";
import { OPERATIONS_MEMBER } from "#runtime/live/operations/invocations.ts";
import { createOperations } from "#runtime/live/operations/registry.ts";
import { createGenerationClock } from "#runtime/relay/generation-clock.ts";
import { createStore } from "#runtime/swap/kernel.ts";

const FAKE_URL = "vscode-svelte-test:vscode";

function standIn(source: string) {
  registerHooks({
    resolve(specifier, context, nextResolve) {
      return specifier === "vscode"
        ? {
            url: FAKE_URL,
            shortCircuit: true
          }
        : nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      return url === FAKE_URL
        ? {
            format: "module",
            source,
            shortCircuit: true
          }
        : nextLoad(url, context);
    }
  });
}

/** `vscode` with no session behind it. */
export function useBuiltVscode() {
  standIn("export {};");
}

/** `vscode` of a session, whose registry is returned. */
export function useSessionVscode() {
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
  Object.assign(globalThis, { [OPERATIONS_MEMBER]: registry });
  standIn(`export const ${OPERATIONS_MEMBER} = globalThis.${OPERATIONS_MEMBER};`);
  return registry;
}
