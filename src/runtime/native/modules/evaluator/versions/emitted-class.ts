// What the server writes into a top-level class for the instance tracker (hot-core's `classes.rs`), read here alone

import type { Constructor } from "./instance-tracker.ts";

/** The key of the static method that gives an instance the public fields it lacks. */
const FIELDS_METHOD = Symbol.for("vscode-svelte.fields");
/** The call that tells of an instance, first in the class's text; its last argument says if the class has `#private`. */
const TRACKING = /__vite_ssr_track__\([^()]*,\s*(?<hasPrivate>true|false)\)/u;

/** Gives an instance the fields it lacks. */
type Fill = (instance: object) => void;

/** What the server says of a class as it is declared: whether it has `#private` members, and what fills its fields. */
interface Declared {
  hasPrivate: boolean;
  fill: Fill | undefined;
}

const declared: WeakMap<object, Declared> = new WeakMap();

/** Notes what the server passed for a class; a server that passes no more than its name is read from the class's text. */
export function declareClass({
  type,
  hasPrivate,
  fill
}: {
  type: object;
  hasPrivate?: boolean | undefined;
  fill?: Fill | undefined;
}) {
  if (hasPrivate !== undefined) {
    declared.set(type, {
      hasPrivate,
      fill
    });
  }
}

/** By instance, the fields it was given that nothing has read yet, with what gives each its value. */
const unread: WeakMap<object, Map<PropertyKey, Fill>> = new WeakMap();

/** Whether a class declares `#private` members, which only what it constructs holds. */
export function hasPrivateMembers(type: Constructor) {
  const known = declared.get(type);
  if (known !== undefined) {
    return known.hasPrivate;
  }

  const text = Function.prototype.toString.call(type);
  return TRACKING.exec(text)?.groups?.["hasPrivate"] === "true";
}

/** The fill of a class from a server that writes it as a static method. */
function staticFill({ next, method }: { next: Constructor; method: unknown }) {
  if (typeof method !== "function") {
    return undefined;
  }

  function fill(target: object) {
    Object(next)[FIELDS_METHOD](target);
  }

  return fill;
}

/** The public fields that `fill` gives an instance: the ones it lacks, and the ones that nothing has read. */
function missingFields({ instance, fill }: { instance: object; fill: Fill }) {
  const waiting = unread.get(instance);
  const missing: PropertyKey[] = [];
  // It asks for each field whether the instance has it, and runs the initializer of one that is not there
  const asked = new Proxy(instance, {
    has(target, key) {
      const isMissing = !(key in target) || waiting?.has(key) === true;
      if (isMissing) {
        missing.push(key);
      }

      return true;
    }
  });
  fill(asked);
  return missing;
}

/**
 * Gives an instance the public fields of `next` it lacks. Their initializers run when the first of them is read: an
 * instance that was disposed may not be collected yet, and one of those must not open a server or a watcher again. An
 * initializer that throws costs it a field, not the swap.
 */
export function fillFields({ instance, next }: { instance: object; next: Constructor }) {
  const known = declared.get(next);
  const method: unknown = Object(next)[FIELDS_METHOD];
  const fill =
    known === undefined
      ? staticFill({
          next,
          method
        })
      : known.fill;
  const isFillable = fill !== undefined && Object.isExtensible(instance);
  if (fill === undefined || !isFillable) {
    return;
  }

  const apply: Fill = fill;

  const missing = missingFields({
    instance,
    fill
  });
  const waiting = unread.get(instance) ?? new Map<PropertyKey, Fill>();
  unread.set(instance, waiting);

  function read(name: PropertyKey) {
    if (!Object.isExtensible(instance)) {
      return undefined;
    }

    for (const key of missing) {
      if (waiting.get(key) === fill) {
        waiting.delete(key);
        delete Object(instance)[key];
      }
    }

    try {
      apply(instance);
    } catch (error) {
      console.error(`A live instance of ${next.name} lacks a field of the new version`, error);
    }

    const value: unknown = Object(instance)[name];
    return value;
  }

  for (const name of missing) {
    waiting.set(name, fill);
    Object.defineProperty(instance, name, {
      enumerable: true,
      configurable: true,
      get: () => read(name),
      set(value: unknown) {
        waiting.delete(name);
        Object.defineProperty(instance, name, {
          enumerable: true,
          configurable: true,
          writable: true,
          value
        });
      }
    });
  }
}
