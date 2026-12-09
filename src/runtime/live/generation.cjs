// @ts-check
// What each entrypoint created in its running generation, and the wrappers that record it.
"use strict";
const { AsyncLocalStorage } = require("node:async_hooks");
const { createStore } = require("../swap/kernel.cjs");
const { disposeAll, isDisposable } = require("./disposables.cjs");
const { createForward, isEventSource } = require("./forward.cjs");
const { invoke } = require("./invocations.cjs");

/** @typedef {import("./disposables.cjs").Disposable} Disposable */
/** @typedef {ReturnType<typeof createGeneration>} Generation */

/**
 * A wrapper's record, with one caller per real function so a wrapped function keeps one identity too.
 * @typedef {import("./forward.cjs").Forwarded & { callers: WeakMap<Function, Function> }} Wrapped
 */

/**
 * @param {object} [parts]
 * @param {() => string | undefined} [parts.ownerOf]  The entrypoint the running code serves, asked outside any scope
 * @param {import("../swap/kernel.cjs").Store} [parts.store]
 */
function createGeneration({ ownerOf = () => undefined, store = createStore() } = {}) {
  const state = store.state({
    name: "generation",
    create: () => ({
      /** Everything created, oldest first, with the entrypoint it belongs to. */
      created: /** @type {{ scope: string | undefined, value: Disposable }[]} */ ([]),
      /** The entrypoint whose code is running; it follows its promises and timers. */
      storage: /** @type {AsyncLocalStorage<string | undefined>} */ (new AsyncLocalStorage()),
      /** Wrappers by the real object they forward to, so each keeps one identity. */
      wrappers: /** @type {WeakMap<object, { record: Wrapped, proxy: any }>} */ (new WeakMap())
    })
  });
  const forward = createForward(store);
  const { storage, wrappers } = state;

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
      state.created.push({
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

  const bind = store.delegating({
    name: "generation.bound",
    /**
     * @this {unknown}
     * @param {{ scope: string, callback: Function }} parts
     * @param {...unknown} args
     */
    implementation({ scope, callback }, ...args) {
      // Each call VS Code makes into the extension is an invocation, which what it starts while pending is tied to
      return storage.run(scope, () =>
        invoke({
          label: callback.name,
          scope,
          task: () => callback.apply(this, args)
        })
      );
    }
  });

  const callerFor = store.delegating({
    name: "generation.call",
    implementation: (
      /** @type {{ real: object, method: Function }} */ { real, method },
      /** @type {unknown[]} */ ...args
    ) => adoptResult(method.apply(real, scoped(args)))
  });

  const answerFor = store.delegating({
    name: "generation.answer",
    implementation(/** @type {Wrapped} */ { real, callers }, value) {
      if (typeof value === "function") {
        let caller = callers.get(value);
        if (!caller) {
          caller = callerFor({
            real,
            method: value
          });
          callers.set(value, caller);
        }

        return caller;
      }

      // Such as `window.tabGroups` or `context.secrets`, whose subscriptions must not outlive the generation either
      return isEventSource(value) ? wrap({ real: value }) : value;
    }
  });

  /**
   * A stand-in for `real` that calls its functions, getters and setters on `real` itself (VS Code's objects keep
   * #private fields, which a proxy `this` cannot reach) and tracks every disposable those calls return.
   * @template {object} T
   * @param {object} parts
   * @param {T} parts.real
   * @param {Readonly<Record<PropertyKey, unknown>>} [parts.overrides]  Properties answered in place of the real ones,
   *   which replace those an earlier call gave
   * @returns {T}
   */
  function wrap({ real, overrides }) {
    const known = wrappers.get(real);
    if (known !== undefined) {
      known.record.extra = overrides ?? known.record.extra;
      return known.proxy;
    }

    /** @type {Wrapped} */
    const record = {
      real,
      extra: overrides ?? {},
      callers: new WeakMap(),
      answer: value => value
    };
    record.answer = answerFor(record);
    const proxy = forward(record);
    wrappers.set(real, {
      record,
      proxy
    });
    return proxy;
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
    const disposables = state.created.filter(isDisposed).map(({ value }) => value);
    state.created = state.created.filter(entry => !isDisposed(entry));
    return disposeAll(disposables.reverse());
  }

  return store.escape({
    prefix: "generation",
    functions: {
      /** Whether the running code was entered as an entrypoint's, which asks no stack. */
      isEntered: () => storage.getStore() !== undefined,
      currentScope,
      run,
      track,
      adopt: adoptResult,
      caller: callerFor,
      wrap,
      dispose
    }
  });
}

module.exports = { createGeneration };
