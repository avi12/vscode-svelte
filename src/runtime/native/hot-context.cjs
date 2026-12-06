// @ts-check
// `import.meta.hot` of the host modules, as Vite defines it: what a module accepts goes to the server, which then names
// it as the boundary of an update, and the module's callbacks take the new version
"use strict";

/** The global by which each graph's modules reach their hot contexts. */
const HOT_REGISTRY = "vscodeHotContexts";

/** @typedef {{ dependencies: string[] | undefined, callback: ((module: any) => unknown) | undefined }} Acceptance */
/** @typedef {{ acceptances: Acceptance[], disposes: ((data: any) => unknown)[], listeners: [string, Function][] }} Record */

/** @returns {Map<string, (id: string) => object>} */
function hotRegistry() {
  const shared = Object(globalThis);
  shared[HOT_REGISTRY] ??= new Map();
  return shared[HOT_REGISTRY];
}

/**
 * What hands a module's new version to a callback: for a list of dependencies a list, with only that one filled in.
 * @param {{ callback: (module: any) => unknown, dependencies: string[] | undefined, id: string }} parts
 */
function givenTo({ callback, dependencies, id }) {
  /** @param {unknown} module */
  function given(module) {
    const isListed = dependencies !== undefined && dependencies.length > 1;
    return callback(isListed ? dependencies.map(known => (known === id ? module : undefined)) : module);
  }
  return given;
}

/** The line that gives a module its `import.meta.hot`. @param {{ token: string, id: string }} parts */
function hotPreamble({ token, id }) {
  return `import.meta.hot=globalThis.${HOT_REGISTRY}.get(${JSON.stringify(token)})(${JSON.stringify(id)});`;
}

/**
 * @param {object} parts
 * @param {(accepted: { id: string, dependency: string | null }) => void} parts.accepts
 * @param {(id: string) => void} parts.invalidate
 * @param {(payload: { event: string, data?: unknown }) => void} parts.send To the plugins.
 */
function createHotContexts({ accepts, invalidate, send }) {
  /** What the running version of each module registered. @type {Map<string, Record>} */
  const records = new Map();
  /** What each module keeps between its versions. @type {Map<string, object>} */
  const data = new Map();

  /** The context of a version of the module that is about to run. @param {string} id */
  function contextOf(id) {
    /** @type {Record} */
    const record = {
      acceptances: [],
      disposes: [],
      listeners: []
    };
    records.set(id, record);
    const kept = data.get(id) ?? {};
    data.set(id, kept);
    return {
      data: kept,
      /**
       * @param {unknown} [first] The callback for its own updates, or the dependencies it takes.
       * @param {(module: any) => unknown} [callback]
       */
      accept(first, callback) {
        const isSelf = first === undefined || typeof first === "function";
        const dependencies = isSelf ? undefined : [first].flat().map(String);
        record.acceptances.push({
          dependencies,
          callback: typeof first === "function" ? /** @type {(module: any) => unknown} */ (first) : callback
        });
        for (const dependency of dependencies ?? [null]) {
          accepts({
            id,
            dependency
          });
        }
      },
      /** @param {(data: any) => unknown} dispose */
      dispose: dispose => record.disposes.push(dispose),
      prune() {},
      decline() {},
      invalidate: () => invalidate(id),
      /**
       * @param {string} event
       * @param {Function} listener
       */
      on(event, listener) {
        record.listeners.push([event, listener]);
      },
      /**
       * @param {string} event
       * @param {Function} listener
       */
      off(event, listener) {
        record.listeners = record.listeners.filter(([known, found]) => known !== event || found !== listener);
      },
      /**
       * @param {string} event
       * @param {unknown} [payload]
       */
      send: (event, payload) =>
        send({
          event,
          data: payload
        })
    };
  }

  /** Runs the dispose callbacks of a module's running version and forgets what it registered. @param {string} id */
  async function dispose(id) {
    const record = records.get(id);
    records.delete(id);
    for (const callback of record?.disposes ?? []) {
      await callback(data.get(id));
    }
  }

  return {
    contextOf,
    dispose,
    /** What takes the new version of `id`, as `acceptedBy` registered it; asked before it is disposed. */
    callbacksOf(/** @type {{ id: string, acceptedBy: string }} */ { id, acceptedBy }) {
      return (records.get(acceptedBy)?.acceptances ?? []).flatMap(({ dependencies, callback }) => {
        const isMatching = dependencies === undefined ? id === acceptedBy : dependencies.includes(id);
        if (!isMatching || !callback) {
          return [];
        }

        return [
          givenTo({
            callback,
            dependencies,
            id
          })
        ];
      });
    },
    /** A custom event of a plugin. @param {{ event: string, data?: unknown }} payload */
    emit({ event, data: payload }) {
      for (const { listeners } of records.values()) {
        for (const [known, listener] of listeners) {
          if (known === event) {
            listener(payload);
          }
        }
      }
    }
  };
}

module.exports = {
  createHotContexts,
  hotPreamble,
  hotRegistry
};
