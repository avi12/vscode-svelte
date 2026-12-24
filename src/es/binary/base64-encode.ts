import { codesOf, textOf } from "./characters.ts";

/** The two alphabets, as the author names them. */
export const Alphabet = {
  BASE64: "base64",
  /** For addresses and file names. */
  BASE64URL: "base64url"
} as const;

/** One of {@link Alphabet}. */
export type Alphabet = (typeof Alphabet)[keyof typeof Alphabet];

/** Whether an option names an alphabet. */
export function isAlphabet(value: unknown): value is Alphabet {
  return Object.values<unknown>(Alphabet).includes(value);
}

const SHARED_CHARACTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const PADDING = "=";
/** Every three bytes are four characters of six bits each. */
const GROUP_BYTES = 3;
const GROUP_CHARACTERS = 4;
const CHARACTER_BITS = 6;
const CHARACTER_MASK = 63;
const BYTE_BITS = 8;

/** The 64 characters of an alphabet, each at its value. */
export function charactersOf(alphabet: Alphabet) {
  return SHARED_CHARACTERS + (alphabet === Alphabet.BASE64URL ? "-_" : "+/");
}

/** The text of some bytes. */
export function encode({ bytes, alphabet, isPadded }: { bytes: Uint8Array; alphabet: Alphabet; isPadded: boolean }) {
  const characters = codesOf(charactersOf(alphabet));
  // A last group of one byte needs two characters, and one of two bytes needs three
  const codes = new Uint8Array(Math.ceil((bytes.length * GROUP_CHARACTERS) / GROUP_BYTES));
  let written = 0;
  let bits = 0;
  let bitCount = 0;
  for (let i = 0; i < codes.length; i++) {
    if (bitCount < CHARACTER_BITS) {
      bits = (bits << BYTE_BITS) | (bytes[written] ?? 0);
      bitCount += BYTE_BITS;
      written++;
    }

    bitCount -= CHARACTER_BITS;
    codes[i] = characters[(bits >> bitCount) & CHARACTER_MASK] ?? 0;
  }

  const missing = isPadded ? -codes.length & (GROUP_CHARACTERS - 1) : 0;
  return textOf(codes) + PADDING.repeat(missing);
}
