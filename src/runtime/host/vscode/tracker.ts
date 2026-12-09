import * as z from "zod";

import { createGuard } from "#lib/zod-guard.ts";

/** Anything VS Code hands out that must be released: a registration, a subscription, a watcher, an item. */
export interface Disposable {
  dispose(): unknown;
}

/** Whether a value can be released, by its `dispose` method (VS Code's own `Disposable` class is not the only one) */
export const isDisposable = createGuard(z.looseObject({ dispose: z.function() }));

/** What one generation of host modules created through the tracked `vscode`, and the means to release it. */
export interface Tracker {
  /** Whether the generation still runs; a listener of one that ended stays silent whatever VS Code still calls. */
  readonly isActive: () => boolean;
  /** Records a disposable, which is disposed with the generation; returns it unchanged. */
  readonly track: <T>(value: T) => T;
  /** How many disposables the generation holds now. */
  readonly size: () => number;
  /** Ends the generation: disposes everything newest first, one that throws does not skip the rest. */
  readonly dispose: () => unknown[];
}

/** A new, running generation's record of what it created. */
export function createTracker() {
  const created: Disposable[] = [];
  let isActive = true;

  function track<T>(value: T) {
    if (!isDisposable(value)) {
      return value;
    }

    if (isActive) {
      created.push(value);
    } else {
      // Registered after the generation ended, such as by a late async callback: nothing may outlive it
      disposeAll([value]);
    }

    return value;
  }

  function dispose() {
    isActive = false;
    return disposeAll(created.splice(0).reverse());
  }

  return {
    isActive: () => isActive,
    track,
    size: () => created.length,
    dispose
  };
}

/** Disposes each, in order; the errors thrown are returned instead of stopping the rest. */
function disposeAll(disposables: readonly Disposable[]) {
  const errors: unknown[] = [];
  for (const disposable of disposables) {
    try {
      disposable.dispose();
    } catch (error) {
      errors.push(error);
    }
  }

  return errors;
}
