import { isName, isObject } from "./guards.ts";
import { createHandleRegistry } from "./handles.ts";
import type { HandleRegistry } from "./handles.ts";
import { isNamespaceName } from "./members.ts";
import { createTracker } from "./tracker.ts";
import type { Tracker } from "./tracker.ts";
import { forwardingTraps } from "./traps.ts";
import { wrapObject } from "./wrap.ts";

export { isDisposable } from "./tracker.ts";
export type { Disposable, Tracker } from "./tracker.ts";
export type { HandleId, HandleRegistry } from "./handles.ts";

/** One generation of host modules' view of `vscode`. */
export interface TrackedVscode<Vscode extends object> {
  /** Same names and shapes as the real module (and its types); what it creates is recorded. */
  readonly vscode: Vscode;
  readonly tracker: Tracker;
  /** Live objects the API hands out, by opaque id, for what cannot cross a bridge. */
  readonly handles: HandleRegistry;
  /** Ends the generation: disposes what it created and forgets its handles; returns the errors thrown. */
  readonly dispose: () => unknown[];
}

let generationCount = 0;

/**
 * The `vscode` module as one generation of host modules sees it. Each `register*`, `create*` and `onDid*` call is
 * made on the real API and its disposable is recorded, so ending the generation (a hot swap) undoes it all.
 * Namespaces come from the generated tables; everything else (classes, enums, `version`) is the real value.
 */
export function createTrackedVscode<Vscode extends object>(real: Vscode) {
  if (!isObject(real)) {
    throw new TypeError("Only an object can be tracked");
  }

  const tracker = createTracker();
  generationCount += 1;
  const handles = createHandleRegistry(`g${generationCount}`);
  const recording = {
    tracker,
    handles
  };
  const namespaces = new Map<string, unknown>();

  function namespaceOf({ key, value }: { key: string; value: object }) {
    const known = namespaces.get(key);
    if (known !== undefined) {
      return known;
    }

    const wrapped = wrapObject({
      real: value,
      namespace: key,
      recording
    });
    namespaces.set(key, wrapped);
    return wrapped;
  }

  function read(key: string | symbol) {
    const value = key === "default" ? vscode : Reflect.get(real, key);
    const isNamespace = isName(key) && isNamespaceName(key) && isObject(value);
    return isNamespace
      ? namespaceOf({
          key,
          value
        })
      : value;
  }

  const vscode: Vscode = new Proxy<Vscode>(Object.create(null), {
    ...forwardingTraps({
      real,
      read
    }),
    has: (_target, key) => key === "default" || key in real
  });

  const tracked: TrackedVscode<Vscode> = {
    vscode,
    tracker,
    handles,
    dispose() {
      handles.clear();
      return tracker.dispose();
    }
  };
  return tracked;
}
