// What lets the live modules be swapped under the running entrypoints: their state, and a stable stand-in for every
// function that leaves them, which looks up the newest implementation by name. Running code and VS Code hold the
// stand-ins, which forward to the store's data, so a newer version of this file takes the store over

import type { Facade, Getters, Methods, Setters, Traps } from "./facade-types.ts";
import type { KeptStates } from "./kept-states.ts";
import { hasMembers, isStandInFor } from "./stand-in.ts";
import { standIn, trapOf } from "./store-data.ts";
import type { Call, StoreData } from "./store-data.ts";

function emptyData() {
  const data: StoreData = {
    states: {},
    implementations: new Map(),
    escaped: new Map(),
    run(call) {
      throw new TypeError(`No kernel runs ${call.name}`);
    }
  };
  return data;
}

/**
 * A store over `data`, which an earlier version's store made: what that one handed out runs through this one from now
 * on.
 */
export function createStore(data = emptyData()) {
  const { states, implementations, escaped } = data;
  data.run = ({ name, leading, self, args }: Call) => latest(name).apply(self, [...leading, ...args]);

  function latest(name: string) {
    const implementation = implementations.get(name);
    if (!implementation) {
      throw new TypeError(`No implementation of ${name}`);
    }

    return implementation;
  }

  /** The state of this name, made once for the store's lifetime. */
  function state<Name extends keyof KeptStates>({ name, create }: { name: Name; create: () => KeptStates[Name] }) {
    const kept = states[name] ?? create();
    states[name] = kept;
    return kept;
  }

  /** A maker of functions bound to a plain record, each running the newest `implementation` of `name`. */
  function delegating<Bound, Args extends unknown[], T>({
    name,
    implementation
  }: {
    name: string;
    implementation: (record: Bound, ...args: Args) => T;
  }) {
    implementations.set(name, implementation);
    return (record: Bound) => {
      const bound: unknown = standIn({
        data,
        name,
        leading: [record]
      });
      function direct(...args: Args) {
        return implementation(record, ...args);
      }

      if (!isStandInFor(direct)(bound)) {
        throw new TypeError(`No delegate of ${name}`);
      }

      return bound;
    };
  }

  /** The one stand-in of the function of this name. */
  function standInOf(name: string) {
    const found =
      escaped.get(name) ??
      standIn({
        data,
        name,
        leading: []
      });
    escaped.set(name, found);
    return found;
  }

  /** One stand-in per function, the same for every version. */
  function escape<Functions extends object>({ prefix, functions }: { prefix: string; functions: Functions }) {
    const keys = [...Object.keys(functions), ...Object.getOwnPropertySymbols(functions)];
    const standIns = keys.map(key => {
      const name = `${prefix}.${String(key)}`;
      const implementation: unknown = Object.getOwnPropertyDescriptor(functions, key)?.value;
      if (typeof implementation === "function") {
        implementations.set(name, implementation);
      }

      return [key, standInOf(name)] as const;
    });
    const stood: Functions = Object.assign({ ...functions }, Object.fromEntries(standIns));
    return stood;
  }

  /** The makers of one kind of member, by key. */
  function makersOf<Bound>({ prefix, functions }: { prefix: string; functions: object }) {
    const makers = Object.entries(functions).map(([key, member]: [string, unknown]) => {
      const name = `${prefix}.${key}`;
      if (typeof member !== "function") {
        throw new TypeError(`No implementation of ${name}`);
      }

      return [
        key,
        delegating({
          name,
          implementation(this: unknown, record: Bound, ...args: unknown[]) {
            return member.apply(this, [record, ...args]);
          }
        })
      ] as const;
    });
    return new Map(makers);
  }

  /** A maker of proxies whose traps take the record in place of the target. */
  function proxying<Bound>({ name, traps }: { name: string; traps: Traps<Bound> }) {
    const makers = makersOf<Bound>({
      prefix: name,
      functions: traps
    });
    return <Target extends object>({ record, target }: { record: Bound; target: Target }) => {
      const handler = Object.fromEntries([...makers].map(([trap, make]) => [trap, trapOf(make(record))]));
      return new Proxy<Target>(target, handler);
    };
  }

  /** A maker of objects whose accessors and methods run the newest implementations on a record. */
  function facading<Bound, Get extends object, Write extends object, Call extends object>({
    name,
    get,
    set,
    call
  }: {
    name: string;
    get?: Get & Getters<Bound>;
    set?: Write & Setters<Bound>;
    call?: Call & Methods<Bound>;
  }) {
    const getters = makersOf<Bound>({
      prefix: `${name}.get`,
      functions: get ?? {}
    });
    const setters = makersOf<Bound>({
      prefix: `${name}.set`,
      functions: set ?? {}
    });
    const methods = makersOf<Bound>({
      prefix: `${name}.call`,
      functions: call ?? {}
    });
    return (record: Bound) => {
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
      const made: unknown = facade;
      const isWhole = hasMembers<Facade<Get, Write, Call>>([...methods.keys(), ...getters.keys(), ...setters.keys()]);
      if (!isWhole(made)) {
        throw new TypeError(`No facade of ${name}`);
      }

      return made;
    };
  }

  return {
    data,
    state,
    delegating,
    escape,
    proxying,
    facading
  };
}

/** What `createStore` answers. */
export type Store = ReturnType<typeof createStore>;
