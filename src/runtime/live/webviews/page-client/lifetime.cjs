// @ts-check
// What a page's scripts leave behind in its window: their listeners and timers, which end before they run again. It is
// sent into the page as text: it may use nothing outside itself
"use strict";

function trackLifetime() {
  const page = /** @type {any} */ (globalThis);
  let generation = 0;
  /** @type {(() => void)[]} */
  const undo = [];
  /** @type {(() => void)[] | undefined} Listeners for a load that already happened */
  let ready;
  for (const target of [window, document]) {
    const add = target.addEventListener.bind(target);
    target.addEventListener = (/** @type {string} */ type, /** @type {any} */ listener, /** @type {any} */ options) => {
      const isLoad = type === "load" || type === "DOMContentLoaded";
      if (ready && isLoad) {
        ready.push(() => listener.call(target, new Event(type)));
        return;
      }

      undo.push(() => target.removeEventListener(type, listener, options));
      add(type, listener, options);
    };
  }
  for (const name of ["setTimeout", "setInterval", "requestAnimationFrame"]) {
    const real = page[name].bind(page);
    page[name] = (/** @type {Function} */ callback, /** @type {unknown[]} */ ...rest) => {
      const born = generation;
      return real(
        (/** @type {unknown[]} */ ...args) => {
          if (born === generation) {
            callback(...args);
          }
        },
        ...rest
      );
    };
  }

  return {
    /** Ends what the scripts started. */
    end() {
      generation += 1;
      for (const remove of undo.splice(0)) {
        remove();
      }

      for (const name of Object.keys(window.constructor.prototype).concat(Object.keys(window))) {
        const isHandler = name.startsWith("on") && typeof page[name] === "function";
        if (isHandler) {
          page[name] = null;
        }
      }

      ready = [];
      return generation;
    },
    /** Calls what the new scripts left waiting for the page to load. */
    loaded() {
      const waiting = ready ?? [];
      ready = undefined;
      for (const call of waiting) {
        call();
      }

      page.onload?.(new Event("load"));
    }
  };
}

module.exports = { trackLifetime };
