// @ts-check
// What each entrypoint created in its running generation, and the wrappers that record it.
"use strict";
const { AsyncLocalStorage } = require("node:async_hooks");
const { disposeAll, isDisposable } = require("./disposables.cjs");
const { forward, isEventSource } = require("./forward.cjs");

/** @typedef {import("./disposables.cjs").Disposable} Disposable */
/** @typedef {ReturnType<typeof createGeneration>} Generation */

/**
 * @param {() => string | undefined} [ownerOf]  The entrypoint the running code serves, asked outside any scope
 */
function createGeneration(ownerOf = () => undefined) {
  /** Everything created, oldest first, with the entrypoint it belongs to. */
  let created = /** @type {{ scope: string | undefined, value: Disposable }[]} */ ([]);
  /** The entrypoint whose code is running; it follows its promises and timers. */
  const storage = /** @type {AsyncLocalStorage<string | undefined>} */ (new AsyncLocalStorage());
  /** Wrappers by the real object they forward to, so each keeps one identity. @type {WeakMap<object, object>} */
  const wrappers = new WeakMap();

  function currentScope() {
    return storage.getStore() ?? ownerOf();
  }

  /**
   * Runs `task` as the entrypoint `scope`'s code.
   * @template T
   * @param {{ scope: string | undefined, task: () => T }} parts
   * @returns {T}
   */
  function run({ scope, task }) {
    return storage.run(scope, task);
  }

  /**
   * @template T
   * @param {T} value
   * @returns {T}
   */
  function track(value) {
    if (isDisposable(value)) {
      created.push({
        scope: currentScope(),
        value
      });
    }

    return value;
  }

  /**
   * What a call through a wrapper answers: a disposable is recorded, and an object that only carries events, such as
   * `notebooks.createRendererMessaging`'s, is wrapped so its subscriptions are recorded.
   * @param {unknown} result
   */
  function adoptResult(result) {
    if (isDisposable(result)) {
      return track(result);
    }

    return isEventSource(result) ? wrap({ real: result }) : result;
  }

  /**
   * The arguments of an API call, each callback among them running as the calling entrypoint's code when VS Code
   * calls it later, so what it registers is that entrypoint's too.
   * @param {unknown[]} args
   */
  function scoped(args) {
    if (!args.some(argument => typeof argument === "function")) {
      return args;
    }

    const scope = currentScope();
    if (scope === undefined) {
      return args;
    }

    return args.map(argument =>
      typeof argument === "function"
        ? bind({
            scope,
            callback: argument
          })
        : argument
    );
  }

  /** @param {{ scope: string, callback: Function }} parts */
  function bind({ scope, callback }) {
    /**
     * @this {unknown}
     * @param {...unknown} args
     */
    function bound(...args) {
      return storage.run(scope, () => callback.apply(this, args));
    }
    return bound;
  }

  /**
   * A stand-in for `real` that calls its functions, getters and setters on `real` itself (VS Code's objects keep
   * #private fields, which a proxy `this` cannot reach) and tracks every disposable those calls return.
   * @template {object} T
   * @param {object} parts
   * @param {T} parts.real
   * @param {Readonly<Record<PropertyKey, unknown>>} [parts.overrides]  Properties answered in place of the real ones
   * @returns {T}
   */
  function wrap({ real, overrides = {} }) {
    const known = wrappers.get(real);
    if (known !== undefined) {
      return /** @type {T} */ (known);
    }

    /** One caller per real function, so a wrapped function keeps one identity too. @type {WeakMap<Function, Function>} */
    const callers = new WeakMap();
    /** @param {Function} method */
    function callerOf(method) {
      const knownCaller = callers.get(method);
      if (knownCaller !== undefined) {
        return knownCaller;
      }

      /** @param {...unknown} args */
      function caller(...args) {
        return adoptResult(method.apply(real, scoped(args)));
      }
      callers.set(method, caller);
      return caller;
    }

    const wrapper = forward({
      real,
      extra: overrides,
      answer(value) {
        if (typeof value === "function") {
          return callerOf(value);
        }

        // Such as `window.tabGroups` or `context.secrets`, whose subscriptions must not outlive the generation either
        return isEventSource(value) ? wrap({ real: value }) : value;
      }
    });
    wrappers.set(real, wrapper);
    return wrapper;
  }

  /**
   * Disposes what an entrypoint created, or everything with no `scope`, newest first; one failing dispose does not
   * stop the rest.
   * @param {string} [scope]
   * @returns {unknown[]} The errors the disposes threw
   */
  function dispose(scope) {
    /** @param {{ scope: string | undefined }} entry */
    function isDisposed(entry) {
      return scope === undefined || entry.scope === scope;
    }
    const disposables = created.filter(isDisposed).map(({ value }) => value);
    created = created.filter(entry => !isDisposed(entry));
    return disposeAll(disposables.reverse());
  }

  return {
    currentScope,
    run,
    track,
    adopt: adoptResult,
    wrap,
    dispose
  };
}

module.exports = { createGeneration };
