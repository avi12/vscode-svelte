// Resources a generation can leave behind for the next one, because disposing them would take something off the
// screen: a terminal and what runs in it, the Problems panel's entries, status items, decorations.

import { disposeAll } from "#runtime/live/generation/disposables.ts";
import type { Disposable } from "#runtime/live/generation/disposables.ts";
import { createForward } from "#runtime/live/generation/forward.ts";
import { createStore } from "#runtime/swap/kernel.ts";
import type { Store } from "#runtime/swap/kernel.ts";
import { isStandInFor } from "#runtime/swap/stand-in.ts";

import { callMember, isResource } from "./api-guards.ts";

/** Something VS Code created that stays on screen until it is disposed. */
export type Resource = Disposable & {
  exitStatus?: unknown;
  selector?: unknown;
};
/** A resource VS Code created, remembered until it is disposed. */
export interface Entry<T extends Disposable> {
  /** What a later generation asks for it by */
  key: string;
  /** The entrypoint holding it */
  scope: string | undefined;
  /** What the extension holds */
  resource: T;
  /** VS Code's own `dispose` */
  dispose: () => unknown;
  /** Whether the running generation asked for it */
  isHeld: boolean;
  /** The `dispose` the extension asked for, not applied yet */
  closing: NodeJS.Immediate | undefined;
}

/** An entry and the set it is in. */
interface Owned {
  entry: Entry<Disposable>;
  entries: Set<Entry<Disposable>>;
}

function close({ entry, entries }: Owned) {
  clearImmediate(entry.closing);
  entries.delete(entry);
  entry.dispose();
}

function disposers(store: Store) {
  const closeLater = store.delegating({
    name: "resources.close",
    implementation: close
  });
  return store.delegating({
    name: "resources.dispose",
    implementation(owned: Owned) {
      owned.entry.closing ??= setImmediate(closeLater(owned));
    }
  });
}

/**
 * Keeps one kind of resource across generations.
 *
 * A host swap disposes a generation's subscriptions through the very `dispose` the extension calls itself, and ends the
 * generation right after, in the same turn of the event loop. So `dispose` applies one turn later, and the end of the
 * generation withdraws it.
 */
export function createKeptResources<T extends Disposable>({
  scopeOf,
  isGone = () => false,
  store = createStore(),
  entries = new Set()
}: {
  /** The entrypoint whose code is running */
  scopeOf: () => string | undefined;
  /** Whether it ended on its own, such as a terminal the user closed */
  isGone?: (resource: T) => boolean;
  store?: Store;
  /** Those of the version before, oldest first */
  entries?: Set<Entry<T>>;
}) {
  const disposeFor = disposers(store);
  const forward = createForward(store);
  const { untouched } = store.escape({
    prefix: "resources",
    functions: {
      untouched: (value: unknown) => value
    }
  });

  function closeNow(entry: Entry<T>) {
    close({
      entry,
      entries
    });
  }

  /** Takes a resource in, answering what the extension gets for it. */
  function own({ key, resource }: { key: string; resource: T }) {
    const entry: Entry<T> = {
      key,
      scope: scopeOf(),
      resource,
      dispose: resource.dispose.bind(resource),
      isHeld: true,
      closing: undefined
    };
    const dispose = disposeFor({
      entry,
      entries
    });
    // Replaced on the object itself, so it still equals what VS Code's events and lists answer. A frozen one, such as
    // a decoration type, takes a stand-in
    if (Object.isFrozen(resource)) {
      const standIn = forward({
        real: resource,
        extra: {
          dispose
        },
        answer: untouched
      });
      if (!isStandInFor(resource)(standIn)) {
        throw new TypeError(`No stand-in of ${key}`);
      }

      entry.resource = standIn;
    } else {
      Object.defineProperty(resource, "dispose", {
        configurable: true,
        value: dispose
      });
    }

    entries.add(entry);
    return entry.resource;
  }

  /**
   * The oldest resource of this key that an ended generation left, if any. One the extension is disposing is disposed
   * right away, so that VS Code has let go of its id before another is created.
   */
  function findFree(key: string) {
    const scope = scopeOf();
    for (const entry of entries) {
      if (isGone(entry.resource)) {
        entries.delete(entry);
        continue;
      }

      const isMatch = entry.key === key && entry.scope === scope;
      if (!isMatch) {
        continue;
      }

      if (entry.closing !== undefined) {
        closeNow(entry);
      } else if (!entry.isHeld) {
        return entry;
      }
    }
    return undefined;
  }

  /** The resource of this key an ended generation left, or a new one. A generation that asks twice gets two. */
  function claim({
    key,
    create,
    adopt
  }: {
    key: string;
    create: () => T;
    /** Applies this request to the resource left behind */
    adopt?: (resource: T) => void;
  }) {
    const kept = findFree(key);
    if (!kept) {
      return own({
        key,
        resource: create()
      });
    }

    kept.isHeld = true;
    adopt?.(kept.resource);
    return kept.resource;
  }

  /** An entrypoint's generation ended, or every one with no `scope`: what it held is the next one's to claim. */
  function release(scope?: string) {
    for (const entry of entries) {
      const isEnded = scope === undefined || entry.scope === scope;
      if (!isEnded) {
        continue;
      }

      clearImmediate(entry.closing);
      entry.closing = undefined;
      entry.isHeld = false;
    }
  }

  function drop(isDropped: (entry: Entry<T>) => boolean) {
    const dropped = [...entries].filter(isDropped);
    return disposeAll(dropped.map(entry => ({ dispose: () => closeNow(entry) })));
  }

  /**
   * Lists what an ended generation left behind.
   * @returns The resources no running generation asked for
   */
  function unclaimed() {
    return [...entries].filter(entry => !entry.isHeld).map(entry => entry.resource);
  }

  /**
   * Marks a resource as held, so it is not dropped.
   * @param resource - One the running generation now holds without having asked for it
   */
  function hold(resource: T) {
    for (const entry of entries) {
      if (entry.resource === resource) {
        entry.isHeld = true;
      }
    }
  }

  return {
    claim,
    release,
    unclaimed,
    hold,
    /**
     * Disposes the unclaimed resources of such keys.
     * @returns What disposing them threw
     */
    discard: (isStale: (key: string) => boolean) => drop(entry => !entry.isHeld && isStale(entry.key)),
    /**
     * Disposes the resources of such keys though they are held, so the next claim creates them anew.
     * @returns The entrypoints that held one
     */
    forget(isStale: (key: string) => boolean) {
      const stale = [...entries].filter(entry => isStale(entry.key));
      drop(entry => stale.includes(entry));
      return stale.flatMap(({ scope }) => (scope === undefined ? [] : [scope]));
    },
    /**
     * Disposes the resources no running generation asked for.
     * @returns What disposing them threw
     */
    dropUnclaimed: () => drop(entry => !entry.isHeld),
    /**
     * Disposes every resource.
     * @returns What disposing them threw
     */
    dropAll: () => drop(() => true)
  };
}

/** The real function, run on its own namespace. */
export function required({ namespace, name }: { namespace: object; name: string }) {
  return (...args: unknown[]) => {
    const created = callMember({
      target: namespace,
      name,
      args
    });
    if (!isResource(created)) {
      throw new TypeError(`${name} answered nothing to dispose`);
    }

    return created;
  };
}
