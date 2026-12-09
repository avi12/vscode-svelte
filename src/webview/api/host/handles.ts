// The live objects a page holds by id, and the listeners it started, grouped by the scope of the component that asked.
// Releasing a scope ends them together; an id means nothing outside the scope that got it
import * as z from "zod";

import { createGuard } from "#lib/zod-guard.ts";
import { DENIED_HANDLE_TYPES } from "#webview/api/denylist.ts";
import { DTO_TYPE, TAG_KEY } from "#webview/api/dto.ts";

/** A scope never holds more handles than this: a page that keeps asking for new ones is leaking them. */
export const MAX_HANDLES_PER_SCOPE = 10_000;

/** Whether a value can be ended: what an event's registration gives back. */
export const hasDispose = createGuard(z.looseObject({ dispose: z.function() }));

/** What a scope holds. */
interface Held {
  objects: Map<string, object>;
  ids: Map<object, string>;
  listeners: Map<number, { dispose(): unknown }>;
}

/** Disposes what a page no longer holds; one that throws must not keep the others alive. */
function disposeQuietly(value: unknown) {
  try {
    if (hasDispose(value)) {
      value.dispose();
    }
  } catch (error) {
    console.warn("A released VS Code object failed to dispose", error);
  }
}

/** The handle store of one bridge. */
export function createHandleStore() {
  const scopes = new Map<string, Held>();
  let lastHandle = 0;

  function held(scope: string) {
    const existing = scopes.get(scope);
    if (existing !== undefined) {
      return existing;
    }

    const created: Held = {
      objects: new Map(),
      ids: new Map(),
      listeners: new Map()
    };
    scopes.set(scope, created);
    return created;
  }

  function dropHandle({ scope, handle }: { scope: string; handle: string }) {
    const entry = scopes.get(scope);
    const object = entry?.objects.get(handle);
    if (entry === undefined || object === undefined) {
      return;
    }

    entry.objects.delete(handle);
    entry.ids.delete(object);
    disposeQuietly(object);
  }

  function dropScope(scope: string) {
    const entry = scopes.get(scope);
    if (entry === undefined) {
      return;
    }

    scopes.delete(scope);
    for (const listener of entry.listeners.values()) {
      disposeQuietly(listener);
    }

    for (const object of entry.objects.values()) {
      disposeQuietly(object);
    }
  }

  return {
    /** A handle for `object` in `scope`: the same object gets the same one, so an event that repeats does not pile up. */
    mint({ scope, object }: { scope: string; object: object }) {
      const type = object.constructor.name;
      if (DENIED_HANDLE_TYPES.test(type)) {
        throw new Error(`A ${type} is never reachable from a page`);
      }

      const entry = held(scope);
      const existing = entry.ids.get(object);
      if (existing !== undefined) {
        return {
          [TAG_KEY]: DTO_TYPE.HANDLE,
          handle: existing,
          type
        };
      }

      if (entry.objects.size >= MAX_HANDLES_PER_SCOPE) {
        throw new Error("The page holds too many VS Code objects: release some");
      }

      const handle = `h${++lastHandle}`;
      entry.objects.set(handle, object);
      entry.ids.set(object, handle);
      return {
        [TAG_KEY]: DTO_TYPE.HANDLE,
        handle,
        type
      };
    },
    resolve({ scope, handle }: { scope: string; handle: string }) {
      return scopes.get(scope)?.objects.get(handle);
    },
    /** Keeps a listener under `id` until it or its scope is released; a second one for the same id is disposed. */
    keepListener({ scope, id, listener }: { scope: string; id: number; listener: { dispose(): unknown } }) {
      const { listeners } = held(scope);
      if (listeners.has(id)) {
        disposeQuietly(listener);
        return false;
      }

      listeners.set(id, listener);
      return true;
    },
    stopListener(id: number) {
      for (const entry of scopes.values()) {
        const listener = entry.listeners.get(id);
        if (listener !== undefined) {
          entry.listeners.delete(id);
          disposeQuietly(listener);
          return;
        }
      }
    },
    /** Ends one handle, or with none the whole scope. */
    release({ scope, handle }: { scope: string; handle?: string | undefined }) {
      if (handle === undefined) {
        dropScope(scope);
        return;
      }

      dropHandle({
        scope,
        handle
      });
    },
    clear() {
      for (const scope of scopes.keys()) {
        dropScope(scope);
      }
    },
    /** How many handles a scope holds. */
    size(scope: string) {
      return scopes.get(scope)?.objects.size ?? 0;
    }
  };
}

/** The store of one bridge. */
export type HandleStore = ReturnType<typeof createHandleStore>;
