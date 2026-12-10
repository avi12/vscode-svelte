// What lets the live modules be swapped under the running entrypoints: their state, and a stable stand-in for every
// function that leaves them, which looks up the newest implementation by name. Running code and VS Code hold the
// stand-ins made here, so a change of this file restarts the entrypoints

import type { Facade, Getters, Methods, Setters, Traps } from "./facade-types.ts";
import type { KeptStates } from "./kept-states.ts";
import { hasMembers, isStandInFor } from "./stand-in.ts";

/** Any function, as far as calling it with a `this` goes. */
interface Invocable {
  apply(self: unknown, args: unknown[]): unknown;
}

/** The state and implementations handed from one version of the live modules to the next. Names are global to a store. */
export function createStore() {
  const states: { [Name in keyof KeptStates]?: KeptStates[Name] } = {};
  const implementations: Map<string, Invocable> = new Map();
  const escaped: Map<string, (...args: unknown[]) => unknown> = new Map();

  function latest(name: string) {
    const implementation = implementations.get(name);
    if (!implementation) {
      throw new TypeError(`No implementation of ${name}`);
    }

    return implementation;
  }

  /** A function that runs the newest implementation of `name`, with `leading` before its own arguments. */
  function calling({ name, leading }: { name: string; leading: unknown[] }) {
    return function (this: unknown, ...args: unknown[]) {
      return latest(name).apply(this, [...leading, ...args]);
    };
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
      const bound: unknown = calling({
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
    let standIn = escaped.get(name);
    if (!standIn) {
      standIn = calling({
        name,
        leading: []
      });
      escaped.set(name, standIn);
    }

    return standIn;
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
      const handler = Object.fromEntries(
        [...makers].map(([trap, make]) => {
          const run = make(record);
          // Past the target, which the record stands for
          return [trap, (_target: unknown, ...args: unknown[]) => run(...args)];
        })
      );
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
    state,
    delegating,
    escape,
    proxying,
    facading
  };
}

/** What `createStore` answers. */
export type Store = ReturnType<typeof createStore>;
