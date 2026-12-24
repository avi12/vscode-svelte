// What the bridge has a host module call where it suspends and where it resumes, so the scopes of `async-hooks.ts` hold
// over it as they do in Node

import { pauseScopes } from "./async-hooks.ts";

type Scopes = ReturnType<typeof pauseScopes>;

/** The scopes of the code that runs now, which is about to suspend. */
export { pauseScopes };

/** Leaves every scope. A microtask starts outside all of them, since each `run` has ended by then. */
function leaveScopes() {
  for (const [storage] of pauseScopes()) {
    storage.enterWith(undefined);
  }
}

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

  for (const [storage, store] of scopes) {
    storage.enterWith(store);
  }
  // Queued now, so it runs once the resumed code yields
  queueMicrotask(leaveScopes);
  return value;
}
