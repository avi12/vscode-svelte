import { splitTopLevel } from "./args.ts";
import { HEIGHT, WIDTH } from "./canvas.ts";

const SAMPLE = "Aa Bb 123";
const SIZE =
  /(?<size>-?[\d.]+(?:px|pt|em|rem|%)|xx-small|x-small|small|medium|large|x-large|xx-large)(?:\/[\d.]+\S*)?\s+(?<families>.+)$/iu;
const WEIGHT = /\b(?<weight>[1-9]00|bold|bolder|lighter)\b/iu;
const STYLE = /\b(?<style>italic|oblique)\b/iu;
const MAX_FONT_SIZE = 11;
const MIN_FONT_SIZE = 8;
const PIXELS_PER_POINT = 4 / 3;
const DEFAULT_SIZE = 16;
const BASELINE_SHIFT = 5;
const UNIT_SCALE = [
  ["pt", PIXELS_PER_POINT],
  ["rem", DEFAULT_SIZE],
  ["em", DEFAULT_SIZE]
] as const;

function sizeInPixels(size: string | undefined) {
  const amount = Number.parseFloat(size ?? "");
  const isUnknown = Number.isNaN(amount) || size === undefined;
  if (isUnknown) {
    return DEFAULT_SIZE;
  }

  const pixels = amount * (UNIT_SCALE.find(([unit]) => size?.endsWith(unit))?.[1] ?? 1);
  return Math.min(Math.max(pixels, MIN_FONT_SIZE), MAX_FONT_SIZE);
}

function escapeAttribute(text: string) {
  return text.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
}

/**
 * The picture of a `font` shorthand or a `font-family` list: the sample `Aa Bb 123` set in the family the value names,
 * in the shorthand's size, weight and style. A family the system does not have shows in the fallback of the list.
 *
 * @example
 * fontPicture({ property: "font", value: "italic 700 14px/1.2 'Segoe UI', sans-serif" }); // the sample in Segoe UI, bold italic
 * @param options - The `property` (`font` or `font-family`) and the `value` text as written.
 * @returns The picture, or undefined when the value names no family.
 */
export function fontPicture({ property, value }: { property: string; value: string }) {
  const isShorthand = property === "font";
  const shorthand = isShorthand ? SIZE.exec(value)?.groups : undefined;
  const families = isShorthand ? shorthand?.["families"] : value;
  const isEmpty = families === undefined || families.trim() === "";
  if (isEmpty) {
    return undefined;
  }

  const list = splitTopLevel({ text: families }).join(", ");
  const head = isShorthand
    ? value.slice(0, shorthand?.["size"] === undefined ? 0 : value.indexOf(shorthand["size"]))
    : "";
  const weight = WEIGHT.exec(head)?.groups?.["weight"];
  const style = STYLE.exec(head)?.groups?.["style"];
  return {
    body: `<text x="${WIDTH / 2}" y="${HEIGHT / 2 + BASELINE_SHIFT}" text-anchor="middle" font-size="${sizeInPixels(shorthand?.["size"])}" font-family="${escapeAttribute(list)}"${weight === undefined ? "" : ` font-weight="${weight}"`}${style === undefined ? "" : ` font-style="${style}"`} fill="#202020">${SAMPLE}</text>`
  };
}
