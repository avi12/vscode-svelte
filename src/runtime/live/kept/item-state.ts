// What a running extension changed on a kept status item. The next generation sets the item up from how VS Code created
// it; then a field the previous one changed while running keeps that value, unless the new code sets it differently
// from how the previous code did: new code wins, also when it no longer sets a field.

import { isDeepStrictEqual } from "node:util";

import type { Disposable } from "#runtime/live/generation/disposables.ts";
import { membersOf } from "#runtime/live/kept/api-guards.ts";
import { createStore } from "#runtime/swap/kernel.ts";
import type { Store } from "#runtime/swap/kernel.ts";

declare module "#runtime/swap/kept-states.ts" {
  interface KeptStates {
    items: {
      records: WeakMap<Item, ItemRecord>;
      pending: Set<Item>;
      isSwapping: boolean;
    };
  }
}

/** What the user sees of a status bar item. */
export const STATUS_BAR_FIELDS = [
  "name",
  "text",
  "tooltip",
  "command",
  "color",
  "backgroundColor",
  "accessibilityInformation"
] as const;
/** What the user sees of a language status item. */
export const LANGUAGE_STATUS_FIELDS = [
  "name",
  "text",
  "detail",
  "severity",
  "command",
  "busy",
  "accessibilityInformation"
] as const;

/** Stands for `show()` and `hide()`, which have no property to read. */
const IS_SHOWN = "isShown";

/** What this uses of a status item. */
type Item = Disposable & {
  show?(): void;
  hide?(): void;
};
type Values = Record<string, unknown>;
interface ItemRecord {
  /** The properties the user sees */
  fields: readonly string[];
  /** Its fields as VS Code created it */
  created: Values;
  /** Its fields once the running code set it up */
  initial: Values;
  /** What the previous code left, until the running code is set up */
  current: Values | undefined;
  /** Whether the running code showed it last */
  isShown: boolean;
  /** Whether VS Code shows it */
  isVisible: boolean;
}

/** Carries what the running code changed on kept status items over to the next code. */
export function createItemStates(store: Store = createStore()) {
  const state = store.state({
    name: "items",
    create: () => ({
      records: new WeakMap<Item, ItemRecord>(),
      /** The items being set up. */
      pending: new Set<Item>(),
      isSwapping: true
    })
  });
  const { records, pending } = state;

  function read({ item, record }: { item: Item; record: ItemRecord }) {
    const properties = membersOf(item);
    return Object.fromEntries(
      record.fields.map(field => [field, field === IS_SHOWN ? record.isShown : properties[field]])
    );
  }

  /** Writes the values that differ, leaving visibility to `show` and `hide`. */
  function write({ item, record, values }: { item: Item; record: ItemRecord; values: Values }) {
    const now = read({
      item,
      record
    });
    const changed = record.fields.filter(field => field !== IS_SHOWN && !isDeepStrictEqual(now[field], values[field]));
    Object.assign(item, Object.fromEntries(changed.map(field => [field, values[field]])));
  }

  function settle(item: Item) {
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
    implementation({ record, isShown, real }: { record: ItemRecord; isShown: boolean; real: () => void }) {
      record.isShown = isShown;
      record.isVisible = isShown;
      real();
    }
  });

  /** Settles the item once its setup, which is synchronous outside a swap, has run. */
  function queue(item: Item) {
    pending.add(item);

    if (!state.isSwapping) {
      setImmediate(later.settle, item);
    }
  }

  /** Takes note of a new item. */
  function track<T extends Item>({
    item,
    fields
  }: {
    item: T;
    /** The properties the user sees */
    fields: readonly string[];
  }) {
    const record: ItemRecord = {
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
    for (const [method, isShown] of [
      ["show", true],
      ["hide", false]
    ] as const) {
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

  /** Hands a kept item to the next code, as VS Code created it. */
  function adopt(item: Item) {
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
