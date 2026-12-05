// How a message crosses HTTP between a device page and its host: JSON, with bytes kept as bytes
import * as z from "zod/mini";

const BYTES_KEY = "vscodeSvelteBytes";
/** Characters `btoa` is fed at once, below the engines' limit of arguments. */
const CHUNK_BYTES = 32_768;

const bytes = z.object({ [BYTES_KEY]: z.string() });

/** The paths, below a device page's URL, of the two directions. */
export const DevicePath = {
  EVENTS: "events",
  MESSAGES: "messages"
} as const;

function toBase64(data: Uint8Array) {
  let binary = "";
  for (let start = 0; start < data.length; start += CHUNK_BYTES) {
    binary += String.fromCharCode(...data.subarray(start, start + CHUNK_BYTES));
  }

  return btoa(binary);
}

/** `message` as one line of text. */
export function encodeMessage(message: unknown) {
  return JSON.stringify({ message }, function replace(this: Record<string, unknown>, key, value: unknown) {
    // Before any `toJSON`, such as a Node `Buffer`'s
    const held = this[key];
    return held instanceof Uint8Array ? { [BYTES_KEY]: toBase64(held) } : value;
  });
}

/**
 * The message `encodeMessage` wrote.
 *
 * @throws {SyntaxError} For text that is no message.
 */
export function decodeMessage(text: string) {
  const parsed: unknown = JSON.parse(text, (_key, value: unknown) => {
    const encoded = bytes.safeParse(value);
    return encoded.success
      ? Uint8Array.from(atob(encoded.data[BYTES_KEY]), character => character.charCodeAt(0))
      : value;
  });
  return z.object({ message: z.optional(z.unknown()) }).parse(parsed).message;
}
