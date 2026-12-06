// @ts-check
// What lets the live modules be swapped under the running entrypoints: their state, and a stable stand-in for every
// function that leaves them, which looks up the newest implementation by name. Running code and VS Code hold the
// stand-ins made here, so a change of this file restarts the entrypoints
"use strict";

/**
 * The state and implementations handed from one version of the live modules to the next. Names are global to a store.
 */
function createStore() {
  /** @type {Map<string, any>} */
  const states = new Map();
  /** @type {Map<string, Function>} */
  const implementations = new Map();
  /** @type {Map<string, Function>} */
  const escaped = new Map();

  /** @param {string} name */
  function latest(name) {
    return /** @type {Function} */ (implementations.get(name));
  }

  /**
   * The state of this name, made once for the store's lifetime.
   * @template T
   * @param {object} parts
   * @param {string} parts.name
   * @param {() => T} parts.create
   * @returns {T}
   */
  function state({ name, create }) {
    if (!states.has(name)) {
      states.set(name, create());
    }

    return states.get(name);
  }

  /**
   * A maker of functions bound to a plain record, each running the newest `implementation` of `name`.
   * @template R
   * @template {unknown[]} A
   * @template T
   * @param {object} parts
   * @param {string} parts.name
   * @param {(record: R, ...args: A) => T} parts.implementation
   * @returns {(record: R) => (...args: A) => T}
   */
  function delegating({ name, implementation }) {
    implementations.set(name, implementation);
    return record => {
      /**
       * @this {unknown}
       * @param {A} args
       */
      function delegate(...args) {
        return latest(name).call(this, record, ...args);
      }
      return delegate;
    };
  }

  /**
   * One stand-in per function, the same for every version.
   * @template {object} F  Functions by their keys, symbols included
   * @param {object} parts
   * @param {string} parts.prefix
   * @param {F} parts.functions
   * @returns {F}
   */
  function escape({ prefix, functions }) {
    const source = /** @type {Record<PropertyKey, Function>} */ (functions);
    const keys = [...Object.keys(source), ...Object.getOwnPropertySymbols(source)];
    const standIns = keys.map(key => {
      const name = `${prefix}.${String(key)}`;
      implementations.set(name, /** @type {Function} */ (source[key]));
      let standIn = escaped.get(name);
      if (!standIn) {
        /**
         * @this {unknown}
         * @param {unknown[]} args
         */
        standIn = function (...args) {
          return latest(name).apply(this, args);
        };
        escaped.set(name, standIn);
      }

      return [key, standIn];
    });
    return /** @type {F} */ (Object.fromEntries(standIns));
  }

  /**
   * A maker of proxies whose traps take the record in place of the target.
   * @template R
   * @param {object} parts
   * @param {string} parts.name
   * @param {Record<string, (record: R, ...args: any[]) => unknown>} parts.traps
   * @returns {(record: R, target?: object) => any}
   */
  function proxying({ name, traps }) {
    const makers = Object.entries(traps).map(([trap, implementation]) => {
      const make = delegating({
        name: `${name}.${trap}`,
        implementation
      });
      return /** @type {const} */ ([trap, make]);
    });
    return (record, target = {}) => {
      const handler = Object.fromEntries(
        makers.map(([trap, make]) => {
          const run = make(record);
          // Past the target, which the record stands for
          return [trap, (/** @type {unknown} */ _target, /** @type {unknown[]} */ ...args) => run(...args)];
        })
      );
      return new Proxy(target, handler);
    };
  }

  /**
   * A maker of objects whose accessors and methods run the newest implementations on a record.
   * @template R
   * @template {object} G
   * @template {object} S
   * @template {object} C
   * @param {object} members
   * @param {string} members.name
   * @param {G & Record<string, (record: R) => unknown>} [members.get]
   * @param {S & Record<string, (record: R, value: any) => void>} [members.set]
   * @param {C & Record<string, (record: R, ...args: any[]) => unknown>} [members.call]
   * @returns {(record: R) => any}
   */
  function facading({ name, get, set, call }) {
    /** @param {{ functions: Record<string, Function> | undefined, kind: string }} parts */
    function makersOf({ functions, kind }) {
      const makers = Object.entries(functions ?? {}).map(([key, implementation]) => {
        const make = delegating({
          name: `${name}.${kind}.${key}`,
          implementation: /** @type {(record: R) => unknown} */ (implementation)
        });
        return /** @type {const} */ ([key, make]);
      });
      return new Map(makers);
    }
    const getters = makersOf({
      functions: get,
      kind: "get"
    });
    const setters = makersOf({
      functions: set,
      kind: "set"
    });
    const methods = makersOf({
      functions: call,
      kind: "call"
    });
    return record => {
      const facade = Object.fromEntries([...methods].map(([key, make]) => [key, make(record)]));
      for (const key of new Set([...getters.keys(), ...setters.keys()])) {
        const getter = getters.get(key);
        const setter = setters.get(key);
        Object.defineProperty(facade, key, {
          configurable: true,
          enumerable: true,
          ...(getter && {
            get: getter(record)
          }),
          ...(setter && {
            set: setter(record)
          })
        });
      }
      return facade;
    };
  }

  return {
    state,
    delegating,
    escape,
    proxying,
    facading
  };
}

/** @typedef {ReturnType<typeof createStore>} Store */

module.exports = { createStore };
