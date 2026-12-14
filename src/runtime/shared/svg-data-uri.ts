const ENCODED_BYTE = /%(?<hex>[0-9A-F]{2})|[^%]/gu;
const HEX_RADIX = 16;
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const BYTES_PER_GROUP = 3;
const BITS_PER_BYTE = 8;
const BITS_PER_DIGIT = 6;
const DIGITS_PER_GROUP = 4;

/** The UTF-8 bytes of a text: percent-encoding writes the non-ASCII ones as pairs of hex digits, the rest stay. */
function bytesOf(text: string) {
  return [...encodeURIComponent(text).matchAll(ENCODED_BYTE)].map(([each, hex]) =>
    hex === undefined ? each.charCodeAt(0) : Number.parseInt(hex, HEX_RADIX)
  );
}

/** Base64 written here rather than with `Buffer` or `btoa`, which a web worker's bare realm may not have. */
function base64Of(bytes: readonly number[]) {
  let text = "";
  for (let from = 0; from < bytes.length; from += BYTES_PER_GROUP) {
    const group = bytes.slice(from, from + BYTES_PER_GROUP);
    const bits =
      group.reduce((all, byte) => (all << BITS_PER_BYTE) | byte, 0) <<
      ((BYTES_PER_GROUP - group.length) * BITS_PER_BYTE);
    const digits = Array.from(
      { length: group.length + 1 },
      (_each, index) => (bits >> ((BYTES_PER_GROUP - index) * BITS_PER_DIGIT)) & 0x3f
    );
    text += digits
      .map(digit => ALPHABET.charAt(digit))
      .join("")
      .padEnd(DIGITS_PER_GROUP, "=");
  }

  return text;
}

/**
 * An SVG as a base64 data URI.
 *
 * @example
 * svgDataUri("<svg/>"); // "data:image/svg+xml;base64,PHN2Zy8+"
 */
export function svgDataUri(svg: string) {
  return `data:image/svg+xml;base64,${base64Of(bytesOf(svg))}`;
}
