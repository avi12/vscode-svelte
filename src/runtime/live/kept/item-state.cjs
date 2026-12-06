// @ts-check
// What a running extension changed on a kept status item. The next generation sets the item up from how VS Code created
// it; then a field the previous one changed while running keeps that value, unless the new code sets it differently
// from how the previous code did: new code wins, also when it no longer sets a field.
"use strict";
const { isDeepStrictEqual } = require("node:util");
const { createStore } = require("../../swap/kernel.cjs");

/** Stands for `show()` and `hide()`, which have no property to read. */
const IS_SHOWN = "isShown";

/**
 * What this uses of a status item.
 * @typedef {import("../disposables.cjs").Disposable & { show?(): void, hide?(): void }} Item
 */
/** @typedef {Record<string, unknown>} Values */
/**
 * @typedef {object} Record_
 * @property {readonly string[]} fields  The properties the user sees
 * @property {Values} created  Its fields as VS Code created it
 * @property {Values} initial  Its fields once the running code set it up
 * @property {Values | undefined} current  What the previous code left, until the running code is set up
 * @property {boolean} isShown  Whether the running code showed it last
 * @property {boolean} isVisible  Whether VS Code shows it
 */

/** @param {import("../../swap/kernel.cjs").Store} [store] */
function createItemStates(store = createStore()) {
  const state = store.state({
    name: "items",
    create: () => ({
      records: /** @type {WeakMap<Item, Record_>} */ (new WeakMap()),
      /** The items being set up. */
      pending: /** @type {Set<Item>} */ (new Set()),
      isSwapping: true
    })
  });
  const { records, pending } = state;

  /**
   * @param {{ item: Item, record: Record_ }} parts
   * @returns {Values}
   */
  function read({ item, record }) {
    const properties = /** @type {Values} */ (/** @type {unknown} */ (item));
    return Object.fromEntries(
      record.fields.map(field => [field, field === IS_SHOWN ? record.isShown : properties[field]])
    );
  }

  /**
   * Writes the values that differ, leaving visibility to `show` and `hide`.
   * @param {{ item: Item, record: Record_, values: Values }} parts
   */
  function write({ item, record, values }) {
    const now = read({
      item,
      record
    });
    const changed = record.fields.filter(field => field !== IS_SHOWN && !isDeepStrictEqual(now[field], values[field]));
    Object.assign(item, Object.fromEntries(changed.map(field => [field, values[field]])));
  }

  /** @param {Item} item */
  function settle(item) {
    const record = records.get(item);
    const isDue = pending.delete(item);
    const isSettled = !record || !isDue;
    if (isSettled) {
      return;
    }

    const { initial: previousInitial, current } = record;
    record.initial = read({
      item,
      record
    });
    record.current = undefined;

    if (!current) {
      return;
    }

    const kept = record.fields.filter(field => {
      const isChanged = !isDeepStrictEqual(current[field], previousInitial[field]);
      return isChanged && isDeepStrictEqual(record.initial[field], previousInitial[field]);
    });
    const values = {
      ...record.initial,
      ...Object.fromEntries(kept.map(field => [field, current[field]]))
    };
    write({
      item,
      record,
      values
    });
    record.isShown = values[IS_SHOWN] === true;

    if (record.isShown !== record.isVisible) {
      record.isVisible = record.isShown;
      item[record.isShown ? "show" : "hide"]?.();
    }
  }

  const later = store.escape({
    prefix: "items",
    functions: {
      settle
    }
  });
  const shownAs = store.delegating({
    name: "items.show",
    implementation(/** @type {{ record: Record_, isShown: boolean, real: () => void }} */ { record, isShown, real }) {
      record.isShown = isShown;
      record.isVisible = isShown;
      real();
    }
  });

  /**
   * Settles the item once its setup, which is synchronous outside a swap, has run.
   * @param {Item} item
   */
  function queue(item) {
    pending.add(item);

    if (!state.isSwapping) {
      setImmediate(later.settle, item);
    }
  }

  /**
   * Takes note of a new item.
   * @template {Item} T
   * @param {object} parts
   * @param {T} parts.item
   * @param {readonly string[]} parts.fields  The properties the user sees
   * @returns {T}
   */
  function track({ item, fields }) {
    /** @type {Record_} */
    const record = {
      fields: [...fields, IS_SHOWN],
      created: {},
      initial: {},
      current: undefined,
      isShown: false,
      isVisible: false
    };
    record.created = read({
      item,
      record
    });
    records.set(item, record);
    for (const [method, isShown] of /** @type {const} */ ([
      ["show", true],
      ["hide", false]
    ])) {
      const real = item[method]?.bind(item);
      if (real) {
        Object.defineProperty(item, method, {
          configurable: true,
          value: shownAs({
            record,
            isShown,
            real
          })
        });
      }
    }

    queue(item);
    return item;
  }

  /**
   * Hands a kept item to the next code, as VS Code created it.
   * @param {Item} item
   */
  function adopt(item) {
    const record = records.get(item);
    if (!record) {
      return;
    }

    // One still being set up belonged to a generation that failed to: what the one before it left stands
    if (!pending.has(item)) {
      record.current = read({
        item,
        record
      });
    }

    write({
      item,
      record,
      values: record.created
    });
    record.isShown = false;
    queue(item);
  }

  return {
    track,
    adopt,
    beginSwap() {
      state.isSwapping = true;
    },
    endSwap() {
      state.isSwapping = false;
      for (const item of pending) {
        settle(item);
      }
    }
  };
}

module.exports = { createItemStates };
