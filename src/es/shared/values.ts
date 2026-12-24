/** Something that can be called; how is for the caller to know. */
export type Callable = (this: never, ...parameters: never[]) => unknown;

/** Whether the value is an object in the sense of the language, functions included. */
export function isObject(value: unknown) {
  return (typeof value === "object" && value !== null) || typeof value === "function";
}

/** Names a value in a message. It never runs the value's own conversion to a string. */
export function shown(value: unknown) {
  return isObject(value) ? "The object" : String(value);
}

/** Refuses a value that is no object, as the engine does. */
export function requireObject(value: unknown): asserts value is Readonly<Record<PropertyKey, unknown>> {
  if (!isObject(value)) {
    throw new TypeError(`${shown(value)} is not an object`);
  }
}

/** Refuses a value that cannot be called, as the engine does. */
export function requireFunction(value: unknown): asserts value is Callable {
  if (typeof value !== "function") {
    throw new TypeError(`${shown(value)} is not a function`);
  }
}
