// @ts-check
// Proxies that answer for the real `vscode` objects, and the checks that tell which values need one.
"use strict";

/** Event properties are named like `onDidChangeTabs`; an object carrying them hands out subscriptions to track. */
const EVENT_NAME = /^on[A-Z]/;

/**
 * A proxy answering for `real` from an empty target: VS Code freezes its namespaces, and the proxy invariants forbid
 * a proxy over a frozen object from answering anything but that object's own values.
 * @template {object} T
 * @template {Readonly<Record<PropertyKey, unknown>>} E
 * @param {object} parts
 * @param {T} parts.real
 * @param {E} parts.extra  Properties answered in place of the real ones
 * @param {(value: unknown) => unknown} parts.answer  What a read of a real property answers, given the real value
 * @returns {T & E}
 */
function forward({ real, extra, answer }) {
  const properties = propertiesOf(real);

  /** @param {string | symbol} key */
  function read(key) {
    return Object.hasOwn(extra, key) ? extra[key] : answer(properties[key]);
  }

  return /** @type {T & E} */ (
    new Proxy(
      {},
      {
        get: (_target, key) => read(key),
        // On the real object, the only `this` that reaches its #private fields, unless `extra` has its own setter
        set(_target, key, value) {
          const setter = Object.getOwnPropertyDescriptor(extra, key)?.set;
          if (setter) {
            setter(value);
          } else {
            properties[key] = value;
          }

          return true;
        },
        has: (_target, key) => key in extra || key in properties,
        ownKeys: () => [...new Set([...ownKeysOf(extra), ...ownKeysOf(properties)])],
        getOwnPropertyDescriptor(_target, key) {
          const descriptor =
            Object.getOwnPropertyDescriptor(extra, key) ?? Object.getOwnPropertyDescriptor(properties, key);
          // Configurable, as the empty target lacks the key; an accessor, so listing keys runs no real getter
          return (
            descriptor && {
              configurable: true,
              enumerable: descriptor.enumerable ?? false,
              get: () => read(key)
            }
          );
        }
      }
    )
  );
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
  forward,
  isNamespace,
  isEventSource
};
