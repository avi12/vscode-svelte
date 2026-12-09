// A stand-in for the extension's `exports`, down to each method, which looks up what runs now at every read and call: a
// consumer that stored one has no old code to keep

import { keysOf } from "#runtime/entrypoints/lifecycle.ts";
import { isNamespace } from "#runtime/live/forward.ts";

/** What `Object.prototype.toString` says of objects that stand in without losing internal slots. */
const ORDINARY_TAG = "[object Object]";

/**
 *
 */
export function isForwardable(value: unknown): value is object {
  return (typeof value === "object" && value !== null) || typeof value === "function";
}

/** Whether `value` holds no code anywhere, so it can be cloned as it is. */
export function isPlainData(value: unknown) {
  const seen = new Set();

  function isData(node: unknown): boolean {
    const isLeaf = !isForwardable(node) || seen.has(node);
    if (isLeaf) {
      return typeof node !== "function";
    }

    seen.add(node);
    const prototype = Object.getPrototypeOf(node);
    const isPlain = Array.isArray(node) || prototype === Object.prototype || prototype === null;
    return (
      isPlain &&
      Object.values(Object.getOwnPropertyDescriptors(node)).every(
        descriptor => "value" in descriptor && isData(descriptor.value)
      )
    );
  }

  return isData(value);
}

/** @param value - A member that holds code a consumer could store */
function isCode(value: unknown) {
  return typeof value === "function" || (isNamespace(value) && Object.prototype.toString.call(value) === ORDINARY_TAG);
}

/** A target that can be called and constructed, with no property a forwarding proxy would have to report. */
function callable() {}

interface Standing {
  /** What is stood for now */
  read: () => unknown;
  /** Members answered by returning their first argument */
  isKept?: (key: PropertyKey) => boolean;
  /** What holds it now, which a call of it has as `this` */
  owner?: () => unknown;
  /** The stand-in of the owner */
  parent?: object;
}

function identity(first: unknown) {
  return first;
}

/** An object, or a function if what is read is one, that reads whatever `read` answers now. */
export function createForwarder({ read, isKept = () => false, owner, parent }: Standing) {
  /** By member, then by whether it can be called. */
  const members: Map<
    PropertyKey,
    {
      object?: any;
      function?: any;
    }
  > = new Map();

  function current(): any {
    const value = read();
    return isForwardable(value) ? value : {};
  }

  function member({ key, value }: { key: PropertyKey; value: unknown }) {
    const kinds = members.get(key) ?? {};
    members.set(key, kinds);
    const kind = typeof value === "function" ? "function" : "object";
    return (kinds[kind] ??= createForwarder({
      read: () => current()[key],
      owner: current,
      parent: forwarder
    }));
  }

  const forwarder: any = new Proxy(typeof read() === "function" ? callable.bind(null) : {}, {
    get(_, key) {
      if (isKept(key)) {
        return identity;
      }

      const value = current()[key];
      // `call`, `bind` and `toString` are the stand-in's own to answer
      const isBuiltIn = [Function.prototype, Object.prototype].some(
        prototype => value === Object.getOwnPropertyDescriptor(prototype, key)?.value
      );
      const isStoodFor = !isBuiltIn && isCode(value);
      return isStoodFor
        ? member({
            key,
            value
          })
        : value;
    },
    set(_, ...[key, value]) {
      current()[key] = value;
      return true;
    },
    has: (_, key) => key in current(),
    deleteProperty: (_, key) => delete current()[key],
    defineProperty(_, ...[key, descriptor]) {
      Object.defineProperty(current(), key, descriptor);
      return true;
    },
    ownKeys: () => keysOf(current()),
    getOwnPropertyDescriptor(_, key) {
      const descriptor = Object.getOwnPropertyDescriptor(current(), key);
      // The target has no such property, so it may not be reported as a fixed one
      return (
        descriptor && {
          ...descriptor,
          configurable: true
        }
      );
    },
    getPrototypeOf: () => Object.getPrototypeOf(current()),
    preventExtensions: () => false,
    // The stand-ins have no private fields, so what holds the method now is its `this`
    apply(_, ...[self, args]) {
      const isOwn = owner !== undefined && (self === parent || self === undefined);
      return (read() as Function).apply(isOwn ? owner() : self, args);
    },
    construct: (_, args) => new (read() as any)(...args)
  });
  return forwarder;
}
