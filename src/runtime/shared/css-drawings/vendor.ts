import type { Drawing } from "./svg.ts";

/** The prefixes a browser put on a value while it was new: `-webkit-grab`, `-moz-box`, `-ms-flexbox`, `-o-pixelated`. */
export const VENDOR_PREFIXES = ["-webkit-", "-moz-", "-ms-", "-o-"] as const;

/**
 * The value without its vendor prefix, which is the value whose picture a prefixed spelling shares.
 *
 * @example
 *   withoutVendorPrefix("-webkit-grab"); // "grab"
 *   withoutVendorPrefix("grab"); // "grab"
 * @param value - A value as the editor lists it.
 * @returns The value after its vendor prefix, or the value itself when it has none.
 */
export function withoutVendorPrefix(value: string) {
  const prefix = VENDOR_PREFIXES.find(known => value.startsWith(known));
  return prefix === undefined ? value : value.slice(prefix.length);
}

/**
 * The picture of a value in a table of pictures: its own, else the one of its unprefixed twin, so a prefixed
 * spelling never needs a copy of a drawing.
 *
 * @example
 *   drawingOf({ drawings: CURSORS, value: "-webkit-grab" }); // the drawing of "grab"
 * @param options.drawings - The pictures of one property, by value.
 * @param options.value - The value, prefixed or not.
 * @returns The drawing, or undefined when neither spelling has one.
 */
export function drawingOf({ drawings, value }: { drawings: ReadonlyMap<string, Drawing>; value: string }) {
  return drawings.get(value) ?? drawings.get(withoutVendorPrefix(value));
}
