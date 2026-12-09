// What lets the live modules be swapped under the running entrypoints: their state, and a stable stand-in for every
// function that leaves them, which looks up the newest implementation by name. Running code and VS Code hold the
// stand-ins made here, so a change of this file restarts the entrypoints

/**
 * The state and implementations handed from one version of the live modules to the next. Names are global to a store.
 */
export function createStore() {
  const states: Map<string, any> = new Map();

  const implementations: Map<string, Function> = new Map();

  const escaped: Map<string, Function> = new Map();

  function latest(name: string) {
    const implementation = implementations.get(name);
    if (!implementation) {
      throw new TypeError(`No implementation of ${name}`);
    }

    return implementation;
  }

  /** The state of this name, made once for the store's lifetime. */
  function state<T>({ name, create }: { name: string; create: () => T }): T {
    if (!states.has(name)) {
      states.set(name, create());
    }

    return states.get(name);
  }

  /** A maker of functions bound to a plain record, each running the newest `implementation` of `name`. */
  function delegating<R, A extends unknown[], T>({
    name,
    implementation
  }: {
    name: string;
    implementation: (record: R, ...args: A) => T;
  }): (record: R) => (...args: A) => T {
    implementations.set(name, implementation);
    return record => {
      function delegate(this: unknown, ...args: A) {
        return Reflect.apply(latest(name), this, [record, ...args]);
      }
      return delegate;
    };
  }

  /** One stand-in per function, the same for every version. */
  function escape<F extends object>({ prefix, functions }: { prefix: string; functions: F }): F {
    const source = functions as Record<PropertyKey, Function>;
    const keys = [...Object.keys(source), ...Object.getOwnPropertySymbols(source)];
    const standIns = keys.map(key => {
      const name = `${prefix}.${String(key)}`;
      implementations.set(name, source[key] as Function);
      let standIn = escaped.get(name);
      if (!standIn) {
        standIn = function (this: unknown, ...args: unknown[]) {
          return Reflect.apply(latest(name), this, args);
        };
        escaped.set(name, standIn);
      }

      return [key, standIn];
    });
    return Object.fromEntries(standIns) as F;
  }

  /** A maker of proxies whose traps take the record in place of the target. */
  function proxying<R>({
    name,
    traps
  }: {
    name: string;
    traps: Record<string, (record: R, ...args: any[]) => unknown>;
  }): (record: R, target?: object) => any {
    const makers = Object.entries(traps).map(([trap, implementation]) => {
      const make = delegating({
        name: `${name}.${trap}`,
        implementation
      });
      return [trap, make] as const;
    });
    return (record, target = {}) => {
      const handler = Object.fromEntries(
        makers.map(([trap, make]) => {
          const run = make(record);
          // Past the target, which the record stands for
          return [trap, (_target: unknown, ...args: unknown[]) => run(...args)];
        })
      );
      return new Proxy(target, handler);
    };
  }

  /** A maker of objects whose accessors and methods run the newest implementations on a record. */
  function facading<R, G extends object, S extends object, C extends object>({
    name,
    get,
    set,
    call
  }: {
    name: string;
    get?: G & Record<string, (record: R) => unknown>;
    set?: S & Record<string, (record: R, value: any) => void>;
    call?: C & Record<string, (record: R, ...args: any[]) => unknown>;
  }): (record: R) => any {
    function makersOf({ functions, kind }: { functions: Record<string, Function> | undefined; kind: string }) {
      const makers = Object.entries(functions ?? {}).map(([key, implementation]) => {
        const make = delegating({
          name: `${name}.${kind}.${key}`,
          implementation: implementation as (record: R) => unknown
        });
        return [key, make] as const;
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

/**
 *
 */
export type Store = ReturnType<typeof createStore>;
