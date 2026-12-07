// @ts-check
// The Node builtins a host module imports whose handles end with its generation: `timers`, `timers/promises` and
// `child_process`
"use strict";
const childProcess = require("node:child_process");
const timers = require("node:timers");
const timersPromises = require("node:timers/promises");
const { promisify } = require("node:util");
const { createTimers } = require("../../../live/handles/timers.cjs");

/** @typedef {import("../../../live/handles/registry.cjs").Handles} Handles */
/** @typedef {import("../../../live/handles/registry.cjs").OwningModule} OwningModule */

/** What `util.promisify` answers for a function that has it. */
const PROMISIFIED = promisify.custom;
/** The functions of `child_process` that start one and leave it running. */
const SPAWNERS = ["spawn", "exec", "execFile", "fork"];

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

/** @param {Handles} handles */
function trackedChildProcess(handles) {
  /** @param {{ child: import("node:child_process").ChildProcess, args: unknown[] }} spawned */
  function adopt({ child, args }) {
    // A detached one is meant to outlive the extension
    if (args.some(argument => Object(argument).detached === true)) {
      return;
    }

    // Not `error`, whose listener would swallow what nothing else handles; `close` follows it
    child.once("close", () => handles.forget(child));
    handles.own({
      handle: child,
      cancel: () => child.kill()
    });
  }

  const spawners = SPAWNERS.map(name => {
    const real = Object(childProcess)[name];
    /** @param {...unknown} args */
    function spawns(...args) {
      const child = real(...args);
      adopt({
        child,
        args
      });
      return child;
    }
    const custom = real[PROMISIFIED];
    if (custom) {
      Object.assign(spawns, {
        [PROMISIFIED](/** @type {unknown[]} */ ...args) {
          const promise = custom(...args);
          adopt({
            child: promise.child,
            args
          });
          return promise;
        }
      });
    }

    return [name, spawns];
  });
  const exported = {
    ...childProcess,
    ...Object.fromEntries(spawners)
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
  const modules = new Map([
    [
      "timers",
      {
        ...exported,
        default: exported
      }
    ],
    ["timers/promises", promises],
    ["child_process", trackedChildProcess(handles)]
  ]);
  return {
    timersFor,
    modules
  };
}

module.exports = { createTrackedBuiltins };
