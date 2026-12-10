// Proxies that answer for the real `vscode` objects, and the checks that tell which values need one.

/** Event properties are named like `onDidChangeTabs`; an object carrying them hands out subscriptions to track. */
import type { Store } from "#runtime/swap/kernel.ts";

export const EVENT_NAME = /^on[A-Z]/;

/** What a proxy answers from; a later version may replace `extra`. */
export interface Forwarded {
  /** The object answered for */
  real: object;
  /** Properties answered in place of the real ones */
  extra: Readonly<Record<PropertyKey, unknown>>;
  /** What a read of a real property answers, given the real value */
  answer: (value: unknown) => unknown;
}

function read({ record: { real, extra, answer }, key }: { record: Forwarded; key: string | symbol }) {
  return Object.hasOwn(extra, key) ? extra[key] : answer(propertiesOf(real)[key]);
}

/** Makes the proxies, whose traps are those of the newest version. */
export function createForward(store: Store) {
  const keyOf = store.delegating({
    name: "forward.property",
    implementation: read
  });
  const proxied = store.proxying({
    name: "forward",
    traps: {
      get: (record: Forwarded, key) =>
        read({
          record,
          key
        }),
      // On the real object, the only `this` that reaches its #private fields, unless `extra` has its own setter
      set({ real, extra }: Forwarded, key, value) {
        const setter = Object.getOwnPropertyDescriptor(extra, key)?.set;
        if (setter) {
          setter(value);
        } else {
          propertiesOf(real)[key] = value;
        }

        return true;
      },
      has: ({ real, extra }: Forwarded, key) => key in extra || key in propertiesOf(real),
      ownKeys: ({ real, extra }: Forwarded) => [...new Set([...ownKeysOf(extra), ...ownKeysOf(propertiesOf(real))])],
      getOwnPropertyDescriptor(record: Forwarded, key) {
        const descriptor =
          Object.getOwnPropertyDescriptor(record.extra, key) ??
          Object.getOwnPropertyDescriptor(propertiesOf(record.real), key);
        // Configurable, as the empty target lacks the key; an accessor, so listing keys runs no real getter
        return (
          descriptor && {
            configurable: true,
            enumerable: descriptor.enumerable ?? false,
            get: keyOf({
              record,
              key
            })
          }
        );
      }
    }
  });

  /**
   * A proxy answering for `real` from an empty target: VS Code freezes its namespaces, and the proxy invariants forbid
   * a proxy over a frozen object from answering anything but that object's own values.
   */
  function forward(record: Forwarded) {
    const target: Record<PropertyKey, unknown> = {};
    return proxied({
      record,
      target
    });
  }

  return forward;
}

/** Its own string keys, then its own symbols. */
function ownKeysOf(object: object) {
  return [...Object.getOwnPropertyNames(object), ...Object.getOwnPropertySymbols(object)];
}

/** Whether `value` is an object, whose properties can be read and written by any key. */
function isObject(value: unknown): value is Record<PropertyKey, unknown> {
  return typeof value === "object" && value !== null;
}

/** `value`'s properties, to read and write by any key. */
function propertiesOf(value: object) {
  if (!isObject(value)) {
    throw new TypeError("Only an object's properties can be forwarded");
  }

  return value;
}

/**
 * Whether `value` is an object with a property that `accepts` takes, looking through its prototypes too (class
 * instances keep their methods there) without running any getter.
 */
function hasMember({
  value,
  accepts
}: {
  value: unknown;
  accepts: (key: string, descriptor: PropertyDescriptor) => boolean;
}) {
  const isNonArrayObject = isObject(value) && !Array.isArray(value);
  if (!isNonArrayObject) {
    return false;
  }

  for (let object = value; object !== null && object !== Object.prototype; object = Object.getPrototypeOf(object)) {
    const descriptors = Object.entries(Object.getOwnPropertyDescriptors(object));
    const hasAccepted = descriptors.some(([key, descriptor]) => key !== "constructor" && accepts(key, descriptor));
    if (hasAccepted) {
      return true;
    }
  }
  return false;
}

/** A namespace such as `window` or `commands`, as opposed to a class, an enum or `version`. */
export function isNamespace(value: unknown): value is object {
  return hasMember({
    value,
    accepts: (_key, descriptor) => typeof descriptor.value === "function"
  });
}

/** Whether `value` carries events, as methods or as getters answering them. */
export function isEventSource(value: unknown): value is object {
  return hasMember({
    value,
    accepts: (key, descriptor) =>
      EVENT_NAME.test(key) && (typeof descriptor.value === "function" || descriptor.get !== undefined)
  });
}
