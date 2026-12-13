// Sockets, servers, watchers, workers, process listeners and global timers end with the generation that made them,
// whether the extension or a dependency of it did. Each is noted at the one function that makes it, which passes every
// other caller in the shared extension host through untouched

import { syncBuiltinESMExports } from "node:module";
import timers from "node:timers";

import { isFunction, isMapOf, isObject } from "#runtime/shared/zod/shapes.ts";

import { note } from "./note-handle.ts";
import { patchProcesses } from "./patches/patch-processes.ts";
import { patchReads } from "./patches/patch-reads.ts";
import { patchSockets } from "./patches/patch-sockets.ts";
import { patchWatchers } from "./patches/patch-watchers.ts";

/** The module that a handle belongs to. */
export interface Owner {
  /** Takes a handle just made */
  own: (parts: { handle: unknown; cancel: () => unknown; isResource?: boolean }) => void;
  /** The handle ended by itself */
  forget: (handle: unknown) => void;
  /** A module of the project read a file with `fs`. */
  read?: ((file: string) => void) | undefined;
  /** The `fetch` the extension's code gets */
  fetch?: typeof fetch | undefined;
}
/** Names the owner of a call that is being made, when it knows one. */
export type Claimant = (parts: { isFrequent: boolean; below: Below }) => Owner | undefined;
/** The function a stack is read from the caller of. */
export type Below = NonNullable<Parameters<typeof Error.captureStackTrace>[1]>;
/** A function that is patched, or what stands in for it. */
type Method = (this: unknown, ...args: unknown[]) => unknown;

/** Where the patched functions find who asks, shared by every copy of this module. */
const CLAIMANTS = Symbol.for("vscode-svelte.handle-claimants");

const isClaimants = isMapOf((value): value is Claimant => typeof value === "function");

function installed() {
  const found: unknown = Object.getOwnPropertyDescriptor(globalThis, CLAIMANTS)?.value;
  if (isClaimants(found)) {
    return found;
  }

  const claimants = new Map<string, Claimant>();
  Object.assign(globalThis, { [CLAIMANTS]: claimants });
  patchAll(claimants);
  return claimants;
}

function patchAll(claimants: Map<string, Claimant>) {
  function ownerOf(parts: Parameters<Claimant>[0]) {
    for (const claimant of claimants.values()) {
      const owner = claimant(parts);
      if (owner) {
        return owner;
      }
    }
    return undefined;
  }

  /** Puts `around` in place of a method, keeping what the function carries, such as its `util.promisify` form. */
  function patch({ target, name, around }: Parameters<Patch>[0]) {
    if (!isObject(target)) {
      return;
    }

    const original = target[name];
    if (!isFunction(original)) {
      return;
    }

    // A method, for a `this` of its own and the name `patched`
    const { patched }: { patched: Method } = {
      patched(...args) {
        return claimants.size === 0
          ? original.apply(this, args)
          : around({
              original,
              self: this,
              args,
              patched
            });
      }
    };
    for (const key of Object.getOwnPropertySymbols(original)) {
      const descriptor = Object.getOwnPropertyDescriptor(original, key);
      if (descriptor) {
        Object.defineProperty(patched, key, descriptor);
      }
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
  patchReads({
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
      const ownFetch: unknown = owner?.fetch;
      return isFunction(ownFetch) ? ownFetch(...args) : original.apply(self, args);
    }
  });
  syncBuiltinESMExports();
}

/** Asks every claimant for the owner of a call. */
export type OwnerOf = (parts: Parameters<Claimant>[0]) => Owner | undefined;
/** Replaces a method with one that notes what each call opens. */
export type Patch = (parts: {
  target: object;
  name: string;
  around: (call: { original: Method; self: unknown; args: unknown[]; patched: Below }) => unknown;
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
          if (!isFunction(callback)) {
            return original.apply(self, args);
          }

          const owner = ownerOf({
            isFrequent: true,
            below: patched
          });
          if (!owner) {
            return original.apply(self, args);
          }

          const handle: unknown = original.call(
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
            end() {
              const stop: unknown = clear;
              if (isFunction(stop)) {
                stop(handle);
              }
            }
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
export function claimWith({ token, claimant }: { token: string; claimant: Claimant }) {
  const claimants = installed();
  claimants.set(token, claimant);
  return () => claimants.delete(token);
}
