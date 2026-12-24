import type { Alphabet } from "./base64-encode.ts";
import { charactersOf } from "./base64-encode.ts";
import type { Decoding } from "./bytes.ts";
import { NO_VALUE, valuesOf } from "./characters.ts";

/** What becomes of a last group with fewer than four characters, as the author names it. */
export const LastChunk = {
  /** It is decoded, padded or not. */
  LOOSE: "loose",
  /** It must be padded, and its spare bits must be zero. */
  STRICT: "strict",
  /** It is left for the next text of a stream. */
  STOP_BEFORE_PARTIAL: "stop-before-partial"
} as const;

/** One of {@link LastChunk}. */
export type LastChunk = (typeof LastChunk)[keyof typeof LastChunk];

/** Whether an option names a handling of the last group. */
export function isLastChunk(value: unknown): value is LastChunk {
  return Object.values<unknown>(LastChunk).includes(value);
}

/** What {@link decode} works on. */
interface Base64Decoding extends Decoding {
  alphabet: Alphabet;
  lastChunk: LastChunk;
}

const PADDING = "=";
const GROUP_CHARACTERS = 4;
const CHARACTER_BITS = 6;
const BYTE_BITS = 8;
/** The characters that may stand anywhere between the others. */
const WHITE_SPACE = "\t\n\f\r ";

/** The place of the first character from `start` on that is no white space. */
function skipSpace({ text, start }: { text: string; start: number }) {
  let index = start;
  while (index < text.length && WHITE_SPACE.includes(text.charAt(index))) {
    index++;
  }

  return index;
}

/** Decodes one text, in groups of four characters. */
class Decoder {
  readonly #decoding: Base64Decoding;
  /** The characters of the group at hand, six bits each. */
  #bits = 0;
  #length = 0;
  #read = 0;
  #written = 0;

  constructor(decoding: Base64Decoding) {
    this.#decoding = decoding;
  }

  #done() {
    return {
      read: this.#read,
      written: this.#written
    };
  }

  #failed(reason: string) {
    return {
      ...this.#done(),
      error: new SyntaxError(`The text is not base64: ${reason}`)
    };
  }

  /** Writes the bytes of the group at hand, one fewer than it has characters. The text up to `end` is done. */
  #finish(end: number) {
    for (let spare = CHARACTER_BITS * this.#length - BYTE_BITS; spare >= 0; spare -= BYTE_BITS) {
      this.#decoding.bytes[this.#written] = this.#bits >> spare;
      this.#written++;
    }

    this.#bits = 0;
    this.#length = 0;
    this.#read = end;
    return this.#done();
  }

  /** Where the text goes on behind the padding that starts at `index`; `undefined` if a second `=` is missing. */
  #endOfPadding(index: number) {
    const { text } = this.#decoding;
    const next = skipSpace({
      text,
      start: index + 1
    });
    if (this.#length !== 2) {
      return next;
    }

    if (next === text.length) {
      return undefined;
    }

    return text.charAt(next) === PADDING
      ? skipSpace({
          text,
          start: next + 1
        })
      : next;
  }

  /** The text goes on with padding at `index`, which only the last group may have. */
  #finishPadded(index: number) {
    const { text, lastChunk } = this.#decoding;
    if (this.#length < 2) {
      return this.#failed("padding stands where it has nothing to fill");
    }

    const end = this.#endOfPadding(index);
    if (end === undefined) {
      const isLeft = lastChunk === LastChunk.STOP_BEFORE_PARTIAL;
      return isLeft ? this.#done() : this.#failed('a second "=" is missing');
    }

    if (end < text.length) {
      return this.#failed("something follows the padding");
    }

    const spare = (CHARACTER_BITS * this.#length) % BYTE_BITS;
    const hasSpareBits = this.#bits % 2 ** spare !== 0;
    const isRefused = lastChunk === LastChunk.STRICT && hasSpareBits;
    return isRefused ? this.#failed("its last character has bits that belong to no byte") : this.#finish(end);
  }

  /** The text ends without padding. */
  #finishUnpadded() {
    const { text, lastChunk } = this.#decoding;
    if (this.#length === 0) {
      return this.#finish(text.length);
    }

    switch (lastChunk) {
      case LastChunk.STOP_BEFORE_PARTIAL:
        return this.#done();
      case LastChunk.STRICT:
        return this.#failed("its last group is not padded");
      default:
        return this.#length === 1 ? this.#failed("its last group has a single character") : this.#finish(text.length);
    }
  }

  /** Takes the six bits of a character, which with its fourth one end a group. */
  #add({ value, end }: { value: number; end: number }) {
    this.#bits = (this.#bits << CHARACTER_BITS) | value;
    this.#length++;

    if (this.#length === GROUP_CHARACTERS) {
      this.#finish(end);
    }
  }

  /** Whether the array has no room for the bytes that the group has with one more character. */
  #isFull() {
    return this.#length > this.#decoding.bytes.length - this.#written;
  }

  run() {
    const { text, bytes, alphabet } = this.#decoding;
    const values = valuesOf(charactersOf(alphabet));
    for (let i = 0; i < text.length && this.#written < bytes.length; i++) {
      const value = values[text.charCodeAt(i)] ?? NO_VALUE;
      if (value !== NO_VALUE) {
        if (this.#isFull()) {
          return this.#done();
        }

        this.#add({
          value,
          end: i + 1
        });
        continue;
      }

      const character = text.charAt(i);
      if (character === PADDING) {
        return this.#finishPadded(i);
      }

      if (!WHITE_SPACE.includes(character)) {
        return this.#failed(`it has "${character}" at ${i}`);
      }
    }

    return this.#written === bytes.length ? this.#done() : this.#finishUnpadded();
  }
}

/** Writes the bytes of a text until the array is full or the text goes wrong. */
export function decode(decoding: Base64Decoding) {
  return new Decoder(decoding).run();
}
