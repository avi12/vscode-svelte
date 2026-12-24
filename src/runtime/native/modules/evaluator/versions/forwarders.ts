// What a module's top-level functions are bound to: a function that calls the newest version of the one it stands for,
// and looks like that one wherever a program can tell (`new`, `instanceof`, `prototype`, `length`, `name`, its text).
// Not a `Proxy`, whose calls cost several times as much, and whose text is `[native code]`

import { constructAs } from "./construct-as.ts";
import type { ModuleRun, TurnOver } from "./module-runs.ts";

type Forwarded = (this: unknown, ...args: unknown[]) => unknown;

/** One version of a function: when it ran, among the versions, and the function its module declares. */
export interface FunctionVersion {
  rank: number;
  fn: Forwarded;
}

/** What the versions of one function share. */
interface Entry {
  /** The one that calls of the older ones reach, once a swap has settled it. */
  settled: FunctionVersion | undefined;
  /** How many versions there were. */
  count: number;
}

/** The function to call for `mine`: a newer one, once a swap has settled it. */
function newestOf({ entry, mine }: { entry: Entry; mine: FunctionVersion }) {
  const { settled } = entry;
  const isSettledNewer = settled !== undefined && settled.rank > mine.rank;
  return isSettledNewer ? settled.fn : mine.fn;
}

/**
 * Stands for a function that `new` calls. What it makes is of the version it stands for, as with a class: a newer one
 * has a `prototype` of its own, of which the code that asks here would not find the instance to be.
 */
function constructible({ entry, mine }: { entry: Entry; mine: FunctionVersion }) {
  return function forwarded(...args) {
    if (new.target !== undefined) {
      return constructAs({
        fn: mine.fn,
        args,
        made: new.target
      });
    }

    return newestOf({
      entry,
      mine
    }).apply(this, args);
  } satisfies Forwarded;
}

/** Stands for a function that `new` refuses, an async one or a generator: a method, whose `this` is the caller's. */
function callable({ entry, mine }: { entry: Entry; mine: FunctionVersion }) {
  return {
    forwarded(...args: unknown[]) {
      return newestOf({
        entry,
        mine
      }).apply(this, args);
    }
  }.forwarded;
}

/** Gives `forwarder` all that `fn`, which no code has seen yet, has besides its code. */
function disguise({ forwarder, fn, text }: { forwarder: Forwarded; fn: Forwarded; text: () => string }) {
  Object.setPrototypeOf(forwarder, Object.getPrototypeOf(fn));
  Object.defineProperties(forwarder, {
    ...Object.getOwnPropertyDescriptors(fn),
    toString: {
      value: text,
      writable: true,
      configurable: true
    }
  });
  const prototype: unknown = Object.getOwnPropertyDescriptor(fn, "prototype")?.value;
  // A generator's names no constructor
  const isNaming = prototype instanceof Object && Object.hasOwn(prototype, "constructor");
  if (isNaming) {
    Object.assign(prototype, { constructor: forwarder });
  }
}

/**
 * Keeps the versions of each module function.
 *
 * @example
 * const forwarders = createForwarders();
 * let run = forwarders.forward({ id: "/a.ts", run: moduleRun, name: "run", latest: runV1 });
 * forwarders.turnOver({ id: "/a.ts", older, newest });
 */
export function createForwarders() {
  const modules: Map<string, Map<string, Entry>> = new Map();
  return {
    /**
     * What the line the server puts first for a top-level function, `name = __vite_ssr_forward__("name", name)`,
     * binds it to: the module's own calls of the function reach the newest version once a swap is over, even from a
     * closure of an older one still running. Until then each version calls itself, so the generation being stopped is
     * stopped by its own code and the one being started starts on its own.
     */
    forward({ id, run, name, latest }: { id: string; run: ModuleRun; name: string; latest: Forwarded }) {
      const entries = modules.get(id) ?? new Map<string, Entry>();
      modules.set(id, entries);
      const entry = entries.get(name) ?? {
        settled: undefined,
        count: 0
      };
      entries.set(name, entry);
      entry.count += 1;
      const mine: FunctionVersion = {
        rank: entry.count,
        fn: latest
      };
      run.functions.set(name, mine);
      const parts = {
        entry,
        mine
      };
      const isConstructible = Object.getPrototypeOf(latest) === Function.prototype;
      const forwarder = isConstructible ? constructible(parts) : callable(parts);
      disguise({
        forwarder,
        fn: latest,
        text: () => Function.prototype.toString.call(newestOf(parts))
      });
      return forwarder;
    },
    /**
     * A swap is over: calls turn over to the version it ran. One that the module declares no more is let go, with all
     * that its version of the module holds, and what still calls it by an older version runs that.
     */
    turnOver({ id, newest }: TurnOver) {
      for (const [name, entry] of modules.get(id) ?? []) {
        entry.settled = newest.functions.get(name);
      }
    }
  };
}
