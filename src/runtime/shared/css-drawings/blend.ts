import type { Drawing } from "./svg.ts";

// Two discs that overlap; the lens where they meet is what a blend mode decides
const LEFT_ONLY = "M8 3.96 A4.6 4.6 0 1 0 8 12.04 A4.6 4.6 0 0 1 8 3.96 Z";
const RIGHT_ONLY = "M8 3.96 A4.6 4.6 0 1 1 8 12.04 A4.6 4.6 0 0 0 8 3.96 Z";
const LENS = "M8 3.96 A4.6 4.6 0 0 1 8 12.04 A4.6 4.6 0 0 1 8 3.96 Z";
const BASE = 0.3;

function blend({ lens, discs = BASE, dashes = "" }: { lens: number; discs?: number; dashes?: string }) {
  return `<path d="${LEFT_ONLY}" fill="currentColor" fill-opacity="${discs}"/><path d="${RIGHT_ONLY}" fill="currentColor" fill-opacity="${discs}"/><path d="${LENS}" fill="currentColor" fill-opacity="${lens}" ${dashes}/>`;
}

const DARKER = blend({ lens: 0.85 });
const LIGHTER = blend({ lens: 0 });
const CONTRAST = blend({ lens: 0.55 });
const DIFFERENCE = blend({
  lens: 0,
  discs: 0.6
});
const CHANNEL = blend({
  lens: 0.2,
  dashes: 'stroke-dasharray="1.4 1.2"'
});
const NORMAL = `<path d="${LEFT_ONLY}" fill="currentColor" fill-opacity="${BASE}"/><circle cx="10.2" cy="8" r="4.6" fill="currentColor" fill-opacity=".75"/>`;

/** The modes both `mix-blend-mode` and `background-blend-mode` take: what the overlap of two discs becomes. */
export const BACKGROUND_BLENDS = new Map<string, Drawing>([
  ["normal", NORMAL],
  ["multiply", DARKER],
  ["darken", DARKER],
  ["color-burn", DARKER],
  ["screen", LIGHTER],
  ["lighten", LIGHTER],
  ["color-dodge", LIGHTER],
  ["overlay", CONTRAST],
  ["soft-light", CONTRAST],
  ["hard-light", CONTRAST],
  ["difference", DIFFERENCE],
  ["exclusion", DIFFERENCE],
  ["hue", CHANNEL],
  ["saturation", CHANNEL],
  ["color", CHANNEL],
  ["luminosity", CHANNEL]
]);

/** The values of `mix-blend-mode`: the same modes, and the two `plus` ones. */
export const BLENDS = new Map<string, Drawing>([
  ...BACKGROUND_BLENDS,
  ["plus-darker", DARKER],
  ["plus-lighter", LIGHTER]
]);
