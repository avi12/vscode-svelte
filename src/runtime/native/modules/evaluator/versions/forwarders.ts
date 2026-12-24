// What a module's top-level functions are bound to: a function that calls the newest version of the one it stands for,
// and looks like that one wherever a program can tell (`new`, `instanceof`, `prototype`, `length`, `name`, its text).
// Not a `Proxy`, whose calls cost several times as much, and whose text is `[native code]`

import { constructAs } from "./construct-as.ts";

type Forwarded = (this: unknown, ...args: unknown[]) => unknown;

/** One version of a function: when it ran, among the versions, and the function its module declares. */
interface Version {
  rank: number;
  fn: Forwarded;
}

/** The versions of one function: the newest that a finished swap has settled, and the one a swap ran. */
interface Entry {
  /** The module that declares it. */
  id: string;
  settled: Version | undefined;
  pending: Version | undefined;
  count: number;
}

/** The function to call for `mine`: a newer one, once a swap has settled it. */
function newestOf({ entry, mine }: { entry: Entry; mine: Version }) {
  const { settled } = entry;
  const isSettledNewer = settled !== undefined && settled.rank > mine.rank;
  return isSettledNewer ? settled.fn : mine.fn;
}

/**
 * Stands for a function that `new` calls. What it makes is of the version it stands for, as with a class: a newer one
 * has a `prototype` of its own, of which the code that asks here would not find the instance to be.
 */
function constructible({ entry, mine }: { entry: Entry; mine: Version }) {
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
function callable({ entry, mine }: { entry: Entry; mine: Version }) {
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
 * let run = forwarders.forward({ id: "/a.ts", name: "run", latest: runV1 });
 * forwarders.settle();
 */
export function createForwarders() {
  const entries: Map<string, Entry> = new Map();
  return {
    /**
     * What the line the server puts first for a top-level function, `name = __vite_ssr_forward__("name", name)`,
     * binds it to: the module's own calls of the function reach the newest version once a swap is over, even from a
     * closure of an older one still running. Until then each version calls itself, so the generation being stopped is
     * stopped by its own code and the one being started starts on its own.
     */
    forward({ id, name, latest }: { id: string; name: string; latest: Forwarded }) {
      const key = JSON.stringify([id, name]);
      const entry = entries.get(key) ?? {
        id,
        settled: undefined,
        pending: undefined,
        count: 0
      };
      entries.set(key, entry);
      entry.count += 1;
      const mine: Version = {
        rank: entry.count,
        fn: latest
      };
      entry.pending = mine;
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
    /** A module did not run through: no call turns over to what that version of it declared. */
    drop(id: string) {
      for (const entry of entries.values()) {
        if (entry.id === id) {
          entry.pending = undefined;
        }
      }
    },
    /**
     * A swap is over: calls turn over to the version it ran. Those of the modules in `held`, which something still runs
     * the version before of, wait for the swap that replaces that too.
     */
    settle(held: ReadonlySet<string> = new Set()) {
      for (const entry of entries.values()) {
        const isDue = entry.pending !== undefined && !held.has(entry.id);
        if (isDue) {
          entry.settled = entry.pending;
          entry.pending = undefined;
        }
      }
    }
  };
}
