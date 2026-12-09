// @ts-check
// The Node builtins a host module imports whose handles end with its generation: `timers` and `timers/promises`, whose
// waits never settle once swapped out. `process-handles.cjs` notes the other handles. Not
// `child_process`: a running process may be handed to the next generation, which nothing here can tell
"use strict";
const timers = require("node:timers");
const timersPromises = require("node:timers/promises");
const { promisify } = require("node:util");
const { createTimers } = require("../../../live/handles/timers.cjs");

/** @typedef {import("../../../live/handles/registry.cjs").Handles} Handles */
/** @typedef {import("../../../live/handles/registry.cjs").OwningModule} OwningModule */

/** What `util.promisify` answers for a function that has it. */
const PROMISIFIED = promisify.custom;

/** Never settles: the code that waits on it was swapped out. */
function forever() {
  return new Promise(() => {});
}

/** @param {Handles} handles */
function trackedPromises(handles) {
  /**
   * A signal that ends the wait when its generation is swapped out, beside the caller's own.
   * @param {{ signal?: AbortSignal } | undefined} options
   */
  function cancellable(options) {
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

  /**
   * One wait, which neither resolves nor rejects once its generation is gone.
   * @param {{ options: object | undefined, start: (options: object) => Promise<unknown> }} parts
   */
  async function wait({ options, start }) {
    const { own, options: signalled } = cancellable(options);
    try {
      return await start(signalled);
    } catch (error) {
      return own.signal.aborted ? forever() : Promise.reject(error);
    } finally {
      handles.forget(own);
    }
  }

  /** @param {...any} args */
  function delay(...args) {
    const [milliseconds, value, options] = args;
    return wait({
      options,
      start: signalled => timersPromises.setTimeout(milliseconds, value, signalled)
    });
  }

  /** @param {...any} args */
  function immediate(...args) {
    const [value, options] = args;
    return wait({
      options,
      start: signalled => timersPromises.setImmediate(value, signalled)
    });
  }

  /**
   * @param {...any} args
   * @yields What the host's own yields.
   */
  async function* interval(...args) {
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
      wait: (/** @type {number} */ milliseconds, /** @type {object} */ options) =>
        delay(milliseconds, undefined, options),
      yield: () => immediate()
    }
  };
  return {
    ...exported,
    default: exported
  };
}

/**
 * @param {Handles} handles
 */
function createTrackedBuiltins(handles) {
  const promises = trackedPromises(handles);
  /** @param {() => OwningModule | undefined} [moduleOf] */
  function timersFor(moduleOf) {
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
  /** By the name without `node:`. @type {Map<string, Record<string, unknown>>} */
  const modules = new Map();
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

module.exports = { createTrackedBuiltins };
