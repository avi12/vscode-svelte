import { apply } from "#es/shared/reflect.ts";

/** What {@link valuesOf} gives for a character that stands for nothing. */
export const NO_VALUE = -1;

const ASCII_COUNT = 128;
/** So many characters are made at once; an engine takes only so many arguments. */
const CHARACTERS_AT_ONCE = 8192;

/** The value of each character by its code: its place in one of the texts. */
export function valuesOf(...texts: string[]) {
  const values = new Int8Array(ASCII_COUNT).fill(NO_VALUE);
  for (const text of texts) {
    for (let i = 0; i < text.length; i++) {
      values[text.charCodeAt(i)] = i;
    }
  }

  return values;
}

/** The code of each character of a text. */
export function codesOf(text: string) {
  return Uint8Array.from(text, character => character.charCodeAt(0));
}

/** The text of some character codes. */
export function textOf(codes: Uint8Array) {
  let text = "";
  for (let start = 0; start < codes.length; start += CHARACTERS_AT_ONCE) {
    text += apply(String.fromCharCode, undefined, codes.subarray(start, start + CHARACTERS_AT_ONCE));
  }

  return text;
}
