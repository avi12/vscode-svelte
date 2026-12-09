// @ts-check
// VS Code fixes a webview view's or custom editor's options when it is registered, and an open webview keeps those it
// was resolved with. So other options register the view type anew at once only with none of it open, and otherwise once
// the user has closed what is open. Whether a hidden page is retained is the exception, which applies at once
"use strict";
const { createStore } = require("../../swap/kernel.cjs");

/** @typedef {import("../disposables.cjs").Disposable} Disposable */
/** @typedef {import("../surfaces.cjs").KeptType<any>} Kept */

/**
 * @typedef {object} Registration A registration that can be made again with other options.
 * @property {string} stamp  Tells its options from others
 * @property {Disposable} current  The one VS Code holds
 * @property {(options: any) => Disposable} register  Registers with VS Code
 * @property {() => unknown} dispose  Unregisters
 */
/**
 * @typedef {object} Wish
 * @property {string} viewType  As the manifest names it
 * @property {Kept} kept  Its webviews and bound provider
 * @property {Registration} registration  The one VS Code holds
 * @property {unknown} options  Those the running code registers with
 */

/**
 * `options` without what only repeats a default, with its keys in order.
 * @param {unknown} options
 * @returns {unknown}
 */
function significant(options) {
  if (typeof options !== "object" || options === null) {
    return options || undefined;
  }

  const entries = Object.entries(options)
    .map(([name, value]) => /** @type {const} */ ([name, significant(value)]))
    .filter(([, value]) => value !== undefined)
    .sort(([left], [right]) => left.localeCompare(right));
  return entries.length === 0 ? undefined : Object.fromEntries(entries);
}

/**
 * What VS Code registers with: always retaining, so that `retainContextWhenHidden` can change with webviews open. A
 * page the code does not retain is given a new document when it is hidden, as VS Code itself would.
 * @param {any} options
 */
function retaining(options) {
  return {
    ...options,
    webviewOptions: {
      ...options?.webviewOptions,
      retainContextWhenHidden: true
    }
  };
}

/** @param {unknown} options */
function stampOf(options) {
  return JSON.stringify(significant(options) ?? {});
}

/**
 * @param {{ register: (options: any) => Disposable, options: unknown }} parts
 * @returns {Registration}
 */
function createRegistration({ register, options }) {
  /** @type {Registration} */
  const registration = {
    stamp: stampOf(retaining(options)),
    current: register(retaining(options)),
    register,
    dispose: () => registration.current.dispose()
  };
  return registration;
}

/**
 * @param {object} [parts]
 * @param {(line: string) => void} [parts.note]  Says what is pending
 * @param {import("../../swap/kernel.cjs").Store} [parts.store]
 */
function createRegistrationOptions({ note = () => {}, store = createStore() } = {}) {
  const pending = store.state({
    name: "registrations",
    create: () => /** @type {Map<string, Wish>} */ (new Map())
  });

  /** Registers with the wished options, which ends the wish. @param {Wish} wish */
  function renew({ viewType, registration, options }) {
    registration.current.dispose();
    registration.current = registration.register(retaining(options));
    registration.stamp = stampOf(retaining(options));
    pending.delete(viewType);
  }

  const closed = store.delegating({
    name: "registrations.closed",
    implementation(/** @type {string} */ viewType) {
      const wish = pending.get(viewType);
      const isClosed = wish?.kept.surfaces.size === 0;
      if (wish && isClosed) {
        renew(wish);
      }
    }
  });

  const { want } = store.escape({
    prefix: "registrations",
    functions: {
      /**
       * Notes the options the new code registers a view type with.
       * @param {Wish} wish
       */
      want(/** @type {Wish} */ wish) {
        const { viewType, kept, registration, options } = wish;
        const previous = pending.get(viewType);
        pending.delete(viewType);

        kept.isDiscarding = !Object(options).webviewOptions?.retainContextWhenHidden;

        if (registration.stamp === stampOf(retaining(options))) {
          return;
        }

        if (kept.surfaces.size === 0) {
          renew(wish);
          return;
        }

        pending.set(viewType, wish);
        kept.onClosed = closed(viewType);
        // The same wait as before the swap is not told again
        const isTold = previous !== undefined && stampOf(previous.options) === stampOf(options);
        if (!isTold) {
          note(`Pending: the new options of ${viewType} apply once you close what is open of it`);
        }
      }
    }
  });

  return { want };
}

/** @typedef {ReturnType<typeof createRegistrationOptions>} RegistrationOptions */

module.exports = {
  createRegistration,
  createRegistrationOptions
};
