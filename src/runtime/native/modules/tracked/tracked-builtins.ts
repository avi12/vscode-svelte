// The Node builtins a host module imports whose handles end with its generation: `timers` and `timers/promises`, whose
// waits never settle once swapped out. `process-handles.cjs` notes the other handles. Not
// `child_process`: a running process may be handed to the next generation, which nothing here can tell

import timers from "node:timers";
import timersPromises from "node:timers/promises";
import { promisify } from "node:util";

import type { Handles } from "../../../live/handles/registry.ts";
import type { OwningModule } from "../../../live/handles/registry.ts";
import { createTimers } from "../../../live/handles/timers.ts";

/** What `util.promisify` answers for a function that has it. */
const PROMISIFIED = promisify.custom;

/** Never settles: the code that waits on it was swapped out. */
function forever() {
  return new Promise(() => {});
}

function trackedPromises(handles: Handles) {
  /** A signal that ends the wait when its generation is swapped out, beside the caller's own. */
  function cancellable(options: { signal?: AbortSignal } | undefined) {
    const own = new AbortController();
    const signal = options?.signal ? AbortSignal.any([options.signal, own.signal]) : own.signal;
    handles.own({
      handle: own,
      cancel: () => own.abort()
    });
    return {
      own,
      options: {
        ...options,
        signal
      }
    };
  }

  /** One wait, which neither resolves nor rejects once its generation is gone. */
  async function wait({
    options,
    start
  }: {
    options: object | undefined;
    start: (options: object) => Promise<unknown>;
  }) {
    const { own, options: signalled } = cancellable(options);
    try {
      return await start(signalled);
    } catch (error) {
      return own.signal.aborted ? forever() : Promise.reject(error);
    } finally {
      handles.forget(own);
    }
  }

  function delay(...args: any[]) {
    const [milliseconds, value, options] = args;
    return wait({
      options,
      start: signalled => timersPromises.setTimeout(milliseconds, value, signalled)
    });
  }

  function immediate(...args: any[]) {
    const [value, options] = args;
    return wait({
      options,
      start: signalled => timersPromises.setImmediate(value, signalled)
    });
  }

  /** @yields What the host's own yields. */
  async function* interval(...args: any[]) {
    const [milliseconds, value, options] = args;
    const { own, options: signalled } = cancellable(options);
    try {
      yield* timersPromises.setInterval(milliseconds, value, signalled);
    } catch (error) {
      if (!own.signal.aborted) {
        throw error;
      }

      await forever();
    } finally {
      handles.forget(own);
    }
  }

  const exported = {
    setTimeout: delay,
    setImmediate: immediate,
    setInterval: interval,
    scheduler: {
      wait: (milliseconds: number, options: object) => delay(milliseconds, undefined, options),
      yield: () => immediate()
    }
  };
  return {
    ...exported,
    default: exported
  };
}

/**
 *
 */
export function createTrackedBuiltins(handles: Handles) {
  const promises = trackedPromises(handles);

  function timersFor(moduleOf?: () => OwningModule | undefined) {
    const own = createTimers({
      handles,
      ...(moduleOf && {
        moduleOf
      })
    });
    Object.assign(own.setTimeout, { [PROMISIFIED]: promises.setTimeout });
    Object.assign(own.setImmediate, { [PROMISIFIED]: promises.setImmediate });
    return own;
  }

  const exported = {
    ...timers,
    ...timersFor(),
    promises: promises.default
  };
  /** By the name without `node:`. */
  const modules: Map<string, Record<string, unknown>> = new Map();
  modules.set("timers", {
    ...exported,
    default: exported
  });
  modules.set("timers/promises", promises);
  return {
    timersFor,
    modules
  };
}
