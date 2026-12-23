// What the bridge has a host module call where it suspends and where it resumes, so the scopes of `async-hooks.ts` hold
// over it as they do in Node

import { processWide } from "#runtime/shared/process-wide.ts";

import { pauseScopes } from "./async-hooks.ts";

type Scopes = ReturnType<typeof pauseScopes>;

const OUTSIDE = Symbol.for("vscode-svelte.scopes-outside");

/** Holds the scopes of the code that others resumed over. */
interface Outside {
  scopes?: Scopes | undefined;
}

function isOutside(value: unknown): value is Outside {
  return typeof value === "object" && value !== null;
}

/**
 * What held before resumed code ran, until it holds again. Shared by each version of the runtime, since code that one
 * of them started resumes beside that of the next.
 */
const outside = processWide({
  key: OUTSIDE,
  is: isOutside,
  create() {
    const made: Outside = {};
    return made;
  }
});

function hold(scopes: Scopes) {
  for (const [storage, store] of scopes) {
    storage.enterWith(store);
  }
}

/** The scopes of the code that runs now, which is about to suspend. */
export { pauseScopes };

/**
 * Puts the scopes back for the synchronous part of the code that resumed, and answers what it resumed with. Where they
 * hold already it does nothing, so a `catch` or `finally` may call it whether or not anything was awaited.
 * @param resumed - The scopes `pauseScopes` answered before the suspension, then the value
 */
export function resumeScopes<Value>(...[scopes, value]: [scopes: Scopes, value: Value]) {
  const isHeld = scopes.every(([storage, store]) => storage.getStore() === store);
  if (isHeld) {
    return value;
  }

  // Several can resume before the first microtask of them runs: what held before them all is what goes back
  if (!outside.scopes) {
    const before = pauseScopes();
    outside.scopes = before;
    // Queued now, so it runs once the resumed code yields
    queueMicrotask(() => {
      outside.scopes = undefined;
      hold(before);
    });
  }

  hold(scopes);
  return value;
}
