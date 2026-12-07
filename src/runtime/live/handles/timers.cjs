// @ts-check
// The timer functions of a host module: the host's own, with each timer noted until it fires or is cleared
"use strict";

/** @typedef {import("./registry.cjs").OwningModule} OwningModule */
/** @typedef {Pick<import("./registry.cjs").Handles, "own" | "forget">} Owner */

/**
 * @param {object} parts
 * @param {Owner} parts.handles
 * @param {() => OwningModule | undefined} [parts.moduleOf] The module being evaluated, which then owns the timer.
 */
function createTimers({ handles, moduleOf = () => undefined }) {
  /**
   * `setTimeout` or `setImmediate`, or with `isRepeating`, `setInterval`.
   * @param {{ schedule: string, cancel: string, isRepeating?: boolean }} names
   */
  function scheduler({ schedule, cancel, isRepeating = false }) {
    /** @param {...any} args The callback, then what the host's own takes */
    return function schedules(...args) {
      const host = Object(globalThis);
      const [callback, ...rest] = args;
      if (typeof callback !== "function") {
        return host[schedule](...args);
      }

      /** @type {unknown} */
      const handle = host[schedule](
        isRepeating
          ? callback
          : /** @this {unknown} @param {...unknown} given */
            function fired(...given) {
              handles.forget(handle);
              return callback.apply(this, given);
            },
        ...rest
      );
      handles.own({
        handle,
        cancel: () => host[cancel](handle),
        module: moduleOf()
      });
      return handle;
    };
  }

  /** @param {string} cancel */
  function canceller(cancel) {
    return (/** @type {unknown} */ handle) => {
      handles.forget(handle);
      Object(globalThis)[cancel](handle);
    };
  }

  return {
    setTimeout: scheduler({
      schedule: "setTimeout",
      cancel: "clearTimeout"
    }),
    setInterval: scheduler({
      schedule: "setInterval",
      cancel: "clearInterval",
      isRepeating: true
    }),
    setImmediate: scheduler({
      schedule: "setImmediate",
      cancel: "clearImmediate"
    }),
    clearTimeout: canceller("clearTimeout"),
    clearInterval: canceller("clearInterval"),
    clearImmediate: canceller("clearImmediate")
  };
}

module.exports = { createTimers };
