// `Uint8Array.fromHex`, and `setFromHex` and `toHex` of its instances (ES2026)
import { define } from "#es/shared/define.ts";

import type { Decoding } from "./bytes.ts";
import { decodedBytes, progressOf, requireBytes, requireMemory, requireText } from "./bytes.ts";
import { codesOf, NO_VALUE, textOf, valuesOf } from "./characters.ts";

const DIGITS = "0123456789abcdef";
/** One byte is two digits. */
const BYTE_DIGITS = 2;
const DIGIT_BITS = 4;
const DIGIT_MASK = 15;

/** Writes the bytes of a text until the array is full or the text goes wrong. */
function decode({ text, bytes }: Decoding) {
  const values = valuesOf(DIGITS, DIGITS.toUpperCase());
  const isEven = text.length % BYTE_DIGITS === 0;
  const count = isEven ? Math.min(bytes.length, text.length / BYTE_DIGITS) : 0;
  let error = isEven ? undefined : new SyntaxError("The text has half a byte: its length is odd");
  let written = 0;
  while (!error && written < count) {
    const start = written * BYTE_DIGITS;
    const high = values[text.charCodeAt(start)] ?? NO_VALUE;
    const low = values[text.charCodeAt(start + 1)] ?? NO_VALUE;
    const isByte = high !== NO_VALUE && low !== NO_VALUE;
    if (isByte) {
      bytes[written] = (high << DIGIT_BITS) | low;
      written++;
    } else {
      error = new SyntaxError(`"${text.slice(start, start + BYTE_DIGITS)}" at ${start} is no byte in hexadecimal`);
    }
  }

  return {
    read: written * BYTE_DIGITS,
    written,
    ...(error && {
      error
    })
  };
}

/** Adds them where the engine lacks them. */
export function install() {
  define({
    target: Uint8Array,
    members: {
      fromHex(text: unknown) {
        requireText(text);
        return decodedBytes({
          size: Math.floor(text.length / BYTE_DIGITS),
          decode: bytes =>
            decode({
              text,
              bytes
            })
        });
      }
    }
  });
  define({
    target: Uint8Array.prototype,
    members: {
      setFromHex(text: unknown) {
        requireBytes(this);
        requireText(text);
        requireMemory(this);
        return progressOf(
          decode({
            text,
            bytes: this
          })
        );
      },
      toHex() {
        requireBytes(this);
        requireMemory(this);
        const digits = codesOf(DIGITS);
        const codes = new Uint8Array(this.length * BYTE_DIGITS);
        for (let i = 0; i < this.length; i++) {
          const byte = this[i] ?? 0;
          codes[i * BYTE_DIGITS] = digits[byte >> DIGIT_BITS] ?? 0;
          codes[i * BYTE_DIGITS + 1] = digits[byte & DIGIT_MASK] ?? 0;
        }

        return textOf(codes);
      }
    }
  });
}
