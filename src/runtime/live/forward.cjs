// @ts-check
// Proxies that answer for the real `vscode` objects, and the checks that tell which values need one.
"use strict";

/** Event properties are named like `onDidChangeTabs`; an object carrying them hands out subscriptions to track. */
const EVENT_NAME = /^on[A-Z]/;

/**
 * What a proxy answers from; a later version may replace `extra`.
 * @typedef {object} Forwarded
 * @property {object} real  The object answered for
 * @property {Readonly<Record<PropertyKey, unknown>>} extra  Properties answered in place of the real ones
 * @property {(value: unknown) => unknown} answer  What a read of a real property answers, given the real value
 */

/** @param {{ record: Forwarded, key: string | symbol }} parts */
function read({ record: { real, extra, answer }, key }) {
  return Object.hasOwn(extra, key) ? extra[key] : answer(propertiesOf(real)[key]);
}

/** @param {import("../swap/kernel.cjs").Store} store */
function createForward(store) {
  const keyOf = store.delegating({
    name: "forward.property",
    implementation: read
  });
  const proxied = store.proxying({
    name: "forward",
    traps: {
      get: (/** @type {Forwarded} */ record, key) =>
        read({
          record,
          key
        }),
      // On the real object, the only `this` that reaches its #private fields, unless `extra` has its own setter
      set(/** @type {Forwarded} */ { real, extra }, key, value) {
        const setter = Object.getOwnPropertyDescriptor(extra, key)?.set;
        if (setter) {
          setter(value);
        } else {
          propertiesOf(real)[key] = value;
        }

        return true;
      },
      has: (/** @type {Forwarded} */ { real, extra }, key) => key in extra || key in propertiesOf(real),
      ownKeys: (/** @type {Forwarded} */ { real, extra }) => [
        ...new Set([...ownKeysOf(extra), ...ownKeysOf(propertiesOf(real))])
      ],
      getOwnPropertyDescriptor(/** @type {Forwarded} */ record, key) {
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
   * @param {Forwarded} record
   * @returns {any}
   */
  function forward(record) {
    return proxied(record);
  }

  return forward;
}

/**
 * Its own string keys, then its own symbols.
 * @param {object} object
 */
function ownKeysOf(object) {
  return [...Object.getOwnPropertyNames(object), ...Object.getOwnPropertySymbols(object)];
}

/**
 * Whether `value` is an object, whose properties can be read and written by any key.
 * @param {unknown} value
 * @returns {value is Record<PropertyKey, unknown>}
 */
function isObject(value) {
  return typeof value === "object" && value !== null;
}

/**
 * `value`'s properties, to read and write by any key.
 * @param {object} value
 */
function propertiesOf(value) {
  if (!isObject(value)) {
    throw new TypeError("Only an object's properties can be forwarded");
  }

  return value;
}

/**
 * Whether `value` is an object with a property that `accepts` takes, looking through its prototypes too (class
 * instances keep their methods there) without running any getter.
 * @param {{ value: unknown, accepts: (key: string, descriptor: PropertyDescriptor) => boolean }} parts
 */
function hasMember({ value, accepts }) {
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

/**
 * A namespace such as `window` or `commands`, as opposed to a class, an enum or `version`.
 * @param {unknown} value
 * @returns {value is object}
 */
function isNamespace(value) {
  return hasMember({
    value,
    accepts: (_key, descriptor) => typeof descriptor.value === "function"
  });
}

/**
 * Whether `value` carries events, as methods or as getters answering them.
 * @param {unknown} value
 * @returns {value is object}
 */
function isEventSource(value) {
  return hasMember({
    value,
    accepts: (key, descriptor) =>
      EVENT_NAME.test(key) && (typeof descriptor.value === "function" || descriptor.get !== undefined)
  });
}

module.exports = {
  EVENT_NAME,
  createForward,
  isNamespace,
  isEventSource
};
