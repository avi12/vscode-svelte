// What outlives a version of the kernel: the store's data, and the two functions that running code and VS Code hold.
// Both only forward, so each version of `kernel.ts` takes over what an earlier one made. A change of this file restarts
// the entrypoints

import type { KeptStates } from "./kept-states.ts";

/** Any function, as far as calling it with a `this` goes. */
export interface Invocable {
  apply(self: unknown, args: unknown[]): unknown;
}

/** One call of a stand-in. */
export interface Call {
  name: string;
  /** What goes before the call's own arguments. */
  leading: unknown[];
  self: unknown;
  args: unknown[];
}

/** The state and implementations handed from one version of the live modules to the next. Names are global to a store. */
export interface StoreData {
  states: { [Name in keyof KeptStates]?: KeptStates[Name] };
  implementations: Map<string, Invocable>;
  escaped: Map<string, (...args: unknown[]) => unknown>;
  /** How the newest kernel runs a call. */
  run: (call: Call) => unknown;
}

/** A function that has the newest kernel run `name`. */
export function standIn({ data, name, leading }: { data: StoreData; name: string; leading: unknown[] }) {
  return function (this: unknown, ...args: unknown[]) {
    return data.run({
      name,
      leading,
      self: this,
      args
    });
  };
}

/** A proxy trap that runs `run` without the target, which a record stands for. */
export function trapOf(run: (...args: unknown[]) => unknown) {
  return (_target: unknown, ...args: unknown[]) => run(...args);
}
