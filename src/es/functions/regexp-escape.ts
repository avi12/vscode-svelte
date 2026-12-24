// `RegExp.escape` (ES2025)
import { define } from "#es/shared/define.ts";
import { shown } from "#es/shared/values.ts";

/** What a pattern has a meaning for: these take a backslash. */
const SYNTAX = "^$\\.*+?()[]{}|/";
/** The control characters with an escape of their own. */
const CONTROLS = new Map([
  ["\t", String.raw`\t`],
  ["\n", String.raw`\n`],
  ["\v", String.raw`\v`],
  ["\f", String.raw`\f`],
  ["\r", String.raw`\r`]
]);
/**
 * What is escaped: a letter or a digit at the start, which would go on an escape before it, white space, half of a
 * surrogate pair, and all punctuation of ASCII but the underscore.
 */
const ESCAPED = /^[\dA-Za-z]|[\s\p{Cs}!-/:-@[-^`{-~]/gu;
const HEX_RADIX = 16;
/** The largest code that `\x` takes, with two digits; `\u` takes four. */
const LARGEST_BYTE = 0xff;
const BYTE_DIGITS = 2;
const UNIT_DIGITS = 4;

function escaped(character: string) {
  if (SYNTAX.includes(character)) {
    return `\\${character}`;
  }

  const code = character.charCodeAt(0);
  const isByte = code <= LARGEST_BYTE;
  const digits = code.toString(HEX_RADIX);
  return (
    CONTROLS.get(character) ??
    (isByte ? `\\x${digits.padStart(BYTE_DIGITS, "0")}` : `\\u${digits.padStart(UNIT_DIGITS, "0")}`)
  );
}

/** Adds it where the engine lacks it. */
export function install() {
  define({
    target: RegExp,
    members: {
      escape(text: unknown) {
        if (typeof text !== "string") {
          throw new TypeError(`${shown(text)} is not a string`);
        }

        return text.replace(ESCAPED, escaped);
      }
    }
  });
}
