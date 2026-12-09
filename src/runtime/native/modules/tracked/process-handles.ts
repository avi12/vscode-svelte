// Sockets, servers, watchers, workers, process listeners and global timers end with the generation that made them,
// whether the extension or a dependency of it did. Each is noted at the one function that makes it, which passes every
// other caller in the shared extension host through untouched

import { syncBuiltinESMExports } from "node:module";
import timers from "node:timers";

import { note } from "./note-handle.ts";
import { patchProcesses } from "./patch-processes.ts";
import { patchSockets } from "./patch-sockets.ts";
import { patchWatchers } from "./patch-watchers.ts";

/**
 *
 */
export interface Owner {
  /** Takes a handle just made */
  own: (parts: { handle: unknown; cancel: () => unknown; isResource?: boolean }) => void;
  /** The handle ended by itself */
  forget: (handle: unknown) => void;
  /** The `fetch` the extension's code gets */
  fetch?: typeof fetch | undefined;
}
/**
 *
 */
export type Claimant = (parts: { isFrequent: boolean; below: Function }) => Owner | undefined;

/** Where the patched functions find who asks, shared by every copy of this module. */
const CLAIMANTS = Symbol.for("vscode-svelte.handle-claimants");

function installed(): Map<string, Claimant> {
  const shared = Object(globalThis);
  if (!shared[CLAIMANTS]) {
    shared[CLAIMANTS] = new Map();
    patchAll(shared[CLAIMANTS]);
  }

  return shared[CLAIMANTS];
}

function patchAll(claimants: Map<string, Claimant>) {
  function ownerOf(parts: { isFrequent: boolean; below: Function }) {
    for (const claimant of claimants.values()) {
      const owner = claimant(parts);
      if (owner) {
        return owner;
      }
    }
    return undefined;
  }

  /** Puts `around` in place of a method, keeping what the function carries, such as its `util.promisify` form. */
  function patch({
    target,
    name,
    around
  }: {
    target: any;
    name: string;
    around: (call: { original: Function; self: any; args: any[]; patched: Function }) => unknown;
  }) {
    const original = target[name];
    if (typeof original !== "function") {
      return;
    }

    function patched(this: unknown, ...args: any[]) {
      return claimants.size === 0
        ? original.apply(this, args)
        : around({
            original,
            self: this,
            args,
            patched
          });
    }
    for (const key of Object.getOwnPropertySymbols(original)) {
      Object.defineProperty(patched, key, Object.getOwnPropertyDescriptor(original, key) as PropertyDescriptor);
    }
    target[name] = patched;
  }

  patchTimers({
    patch,
    ownerOf
  });
  patchSockets({
    patch,
    ownerOf
  });
  patchWatchers({
    patch,
    ownerOf
  });
  patchProcesses({
    patch,
    ownerOf
  });
  patch({
    target: globalThis,
    name: "fetch",
    around({ original, self, args, patched }) {
      const owner = ownerOf({
        isFrequent: true,
        below: patched
      });
      return owner?.fetch ? owner.fetch(...(args as Parameters<typeof fetch>)) : original.apply(self, args);
    }
  });
  syncBuiltinESMExports();
}

/**
 *
 */
export type OwnerOf = (parts: Parameters<Claimant>[0]) => Owner | undefined;
/**
 *
 */
export type Patch = (parts: {
  target: any;
  name: string;
  around: (call: { original: Function; self: any; args: any[]; patched: Function }) => unknown;
}) => void;

function patchTimers({ patch, ownerOf }: { patch: Patch; ownerOf: OwnerOf }) {
  const kinds = [
    {
      name: "setTimeout",
      clear: clearTimeout,
      isOnce: true
    },
    {
      name: "setInterval",
      clear: clearInterval,
      isOnce: false
    },
    {
      name: "setImmediate",
      clear: clearImmediate,
      isOnce: true
    }
  ];
  for (const target of [globalThis, timers]) {
    for (const { name, clear, isOnce } of kinds) {
      patch({
        target,
        name,
        around({ original, self, args, patched }) {
          const [callback, ...rest] = args;
          const owner =
            typeof callback === "function"
              ? ownerOf({
                  isFrequent: true,
                  below: patched
                })
              : undefined;
          if (!owner) {
            return original.apply(self, args);
          }

          const handle: any = original.call(
            self,
            isOnce
              ? function fired(this: unknown, ...given: unknown[]) {
                  owner.forget(handle);
                  return callback.apply(this, given);
                }
              : callback,
            ...rest
          );
          note({
            owner,
            handle,
            end: () => clear(handle)
          });
          return handle;
        }
      });
    }
  }
}

/**
 * Asks `claimant` about every handle made from now on.
 * @returns Stops asking.
 */
export function claimWith({ token, claimant }: { token: string; claimant: Claimant }): () => void {
  const claimants = installed();
  claimants.set(token, claimant);
  return () => claimants.delete(token);
}
