// The shapes many modules check for
import type { Uri } from "vscode";
import type * as mini from "zod/mini";

import { lazyGuard } from "./guard.ts";

/** Any object, a class instance or a module among them, whose members are still unknown. */
export const isObject = lazyGuard(z =>
  z.custom<Record<PropertyKey, unknown>>(value => typeof value === "object" && value !== null)
);

export const isFunction = lazyGuard(z =>
  z.custom<(...args: unknown[]) => unknown>(value => typeof value === "function")
);

/** A member that is called, whose parameters and answer no check can see. */
export function method(z: typeof mini) {
  return z.custom<(...args: unknown[]) => unknown>(value => typeof value === "function");
}

/** A `Map` whose every value `isValue` accepts. */
export function isMapOf<Value>(isValue: (value: unknown) => value is Value) {
  return (value: unknown): value is Map<string, Value> => value instanceof Map && [...value.values()].every(isValue);
}

// A string too, which VS Code's own descriptions of an extension may hold in its place
export const isUri = lazyGuard(z =>
  z.custom<Uri>(value => typeof value === "string" || typeof membersOf(value)["fsPath"] === "string")
);

export const isString = lazyGuard(z => z.string());

export const isThenable = lazyGuard(z =>
  z.custom<PromiseLike<unknown>>(
    value => typeof value === "object" && value !== null && "then" in value && typeof value.then === "function"
  )
);

export const isDisposable = lazyGuard(z =>
  z.custom<{ dispose(): unknown }>(
    value => typeof value === "object" && value !== null && "dispose" in value && typeof value.dispose === "function"
  )
);

/** A value whose members can be read by name. */
const isIndexable = lazyGuard(z =>
  z.custom<Readonly<Record<PropertyKey, unknown>>>(
    value => (typeof value === "object" && value !== null) || typeof value === "function"
  )
);

const NO_MEMBERS: Readonly<Record<PropertyKey, unknown>> = Object.freeze({});

/** The members of a value whose shape is unknown; one that is neither an object nor a function has none. */
export function membersOf(value: unknown) {
  return isIndexable(value) ? value : NO_MEMBERS;
}

/** The items of what should be a list; anything else holds none. */
export function itemsOf(value: unknown) {
  const items: readonly unknown[] = Array.isArray(value) ? value : [];
  return items;
}
