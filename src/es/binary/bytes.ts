import { apply } from "#es/shared/reflect.ts";
import { shown } from "#es/shared/values.ts";

/** What a decoder did with a text. */
export interface Decoded {
  /** How many characters it is done with. */
  read: number;
  /** How many bytes it wrote. */
  written: number;
  /** Set when the text is wrong; what came before is written all the same. */
  error?: SyntaxError;
}

/** What a decoder works on. */
export interface Decoding {
  text: string;
  bytes: Uint8Array;
}

/** Refuses anything but a Uint8Array as what a method was called on; an instance of a subclass is one. */
export function requireBytes(value: unknown): asserts value is Uint8Array {
  const typedArray: object = Object.getPrototypeOf(Uint8Array.prototype);
  const kind = Object.getOwnPropertyDescriptor(typedArray, Symbol.toStringTag)?.get;
  const name: unknown = kind && apply(kind, value, []);
  if (name !== "Uint8Array") {
    throw new TypeError("This is not a Uint8Array");
  }
}

/**
 * Refuses an array whose memory was handed on or shrank away from under it. The methods look only after they have read
 * their options, since a getter there can do that.
 */
export function requireMemory(bytes: Uint8Array) {
  Uint8Array.prototype.at.call(bytes, 0);
}

/** Refuses anything but a string: these methods convert nothing. */
export function requireText(value: unknown): asserts value is string {
  if (typeof value !== "string") {
    throw new TypeError(`${shown(value)} is not a string`);
  }
}

/** A new array of what a decoder writes; `size` is the most that it can be. */
export function decodedBytes({ size, decode }: { size: number; decode(bytes: Uint8Array): Decoded }) {
  const bytes = new Uint8Array(size);
  const { written, error } = decode(bytes);
  if (error) {
    throw error;
  }

  return bytes.slice(0, written);
}

/** The result of the methods that decode into an array they are given. */
export function progressOf({ read, written, error }: Decoded) {
  if (error) {
    throw error;
  }

  return {
    read,
    written
  };
}
