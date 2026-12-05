// @ts-check
// Resources a generation can leave behind for the next one, because disposing them would take something off the
// screen: a terminal and what runs in it, the Problems panel's entries, status items, decorations.
"use strict";
const { disposeAll } = require("../disposables.cjs");
const { forward } = require("../forward.cjs");

/** @typedef {import("../disposables.cjs").Disposable} Disposable */
/**
 * A resource VS Code created, remembered until it is disposed.
 * @template {Disposable} T
 * @typedef {object} Entry
 * @property {string} key  What a later generation asks for it by
 * @property {string | undefined} scope  The entrypoint holding it
 * @property {T} resource  What the extension holds
 * @property {() => unknown} dispose  VS Code's own `dispose`
 * @property {boolean} isHeld  Whether the running generation asked for it
 * @property {NodeJS.Immediate | undefined} closing  The `dispose` the extension asked for, not applied yet
 */

/**
 * Keeps one kind of resource across generations.
 *
 * A host swap disposes a generation's subscriptions through the very `dispose` the extension calls itself, and ends the
 * generation right after, in the same turn of the event loop. So `dispose` applies one turn later, and the end of the
 * generation withdraws it.
 * @template {Disposable} T
 * @param {object} parts
 * @param {() => string | undefined} parts.scopeOf  The entrypoint whose code is running
 * @param {(resource: T) => boolean} [parts.isGone]  Whether it ended on its own, such as a terminal the user closed
 */
function createKeptResources({ scopeOf, isGone = () => false }) {
  /** Oldest first. @type {Set<Entry<T>>} */
  const entries = new Set();

  /** @param {Entry<T>} entry */
  function close(entry) {
    clearImmediate(entry.closing);
    entries.delete(entry);
    entry.dispose();
  }

  /**
   * Takes a resource in, answering what the extension gets for it.
   * @param {object} parts
   * @param {string} parts.key
   * @param {T} parts.resource
   * @returns {T}
   */
  function own({ key, resource }) {
    /** @type {Entry<T>} */
    const entry = {
      key,
      scope: scopeOf(),
      resource,
      dispose: resource.dispose.bind(resource),
      isHeld: true,
      closing: undefined
    };
    function dispose() {
      entry.closing ??= setImmediate(close, entry);
    }

    // Replaced on the object itself, so it still equals what VS Code's events and lists answer. A frozen one, such as
    // a decoration type, takes a stand-in
    if (Object.isFrozen(resource)) {
      entry.resource = forward({
        real: resource,
        extra: {
          dispose
        },
        answer: value => value
      });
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
   * @param {string} key
   */
  function findFree(key) {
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
        close(entry);
      } else if (!entry.isHeld) {
        return entry;
      }
    }
    return undefined;
  }

  /**
   * The resource of this key an ended generation left, or a new one. A generation that asks twice gets two.
   * @param {object} parts
   * @param {string} parts.key
   * @param {() => T} parts.create
   * @param {(resource: T) => void} [parts.adopt]  Applies this request to the resource left behind
   * @returns {T}
   */
  function claim({ key, create, adopt }) {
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

  /**
   * An entrypoint's generation ended, or every one with no `scope`: what it held is the next one's to claim.
   * @param {string} [scope]
   */
  function release(scope) {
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

  /** @param {(entry: Entry<T>) => boolean} isDropped */
  function drop(isDropped) {
    const dropped = [...entries].filter(isDropped);
    return disposeAll(dropped.map(entry => ({ dispose: () => close(entry) })));
  }

  /** @returns {T[]} The resources no running generation asked for */
  function unclaimed() {
    return [...entries].filter(entry => !entry.isHeld).map(entry => entry.resource);
  }

  /** @param {T} resource  One the running generation now holds without having asked for it */
  function hold(resource) {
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
     * @param {(key: string) => boolean} isStale
     * @returns {unknown[]} What disposing the unclaimed resources of such a key threw
     */
    discard: isStale => drop(entry => !entry.isHeld && isStale(entry.key)),
    /**
     * Disposes the resources of such keys though they are held, so the next claim creates them anew.
     * @param {(key: string) => boolean} isStale
     * @returns {string[]} The entrypoints that held one
     */
    forget(isStale) {
      const stale = [...entries].filter(entry => isStale(entry.key));
      drop(entry => stale.includes(entry));
      return stale.flatMap(({ scope }) => (scope === undefined ? [] : [scope]));
    },
    /** @returns {unknown[]} What disposing the resources no running generation asked for threw */
    dropUnclaimed: () => drop(entry => !entry.isHeld),
    /** @returns {unknown[]} What disposing every resource threw */
    dropAll: () => drop(() => true)
  };
}

module.exports = { createKeptResources };
