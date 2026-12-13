import { rect } from "./shapes.ts";
import { FAINT } from "./svg.ts";
import type { Drawing } from "./svg.ts";

const FLOAT_TOP = 2;
const FLOAT_SIZE = 5;

function floating({ x }: { x: number }) {
  return rect({
    x,
    y: FLOAT_TOP,
    width: FLOAT_SIZE,
    height: FLOAT_SIZE
  });
}

const ON_LEFT = floating({ x: 2 });
const ON_RIGHT = floating({ x: 9 });
const BESIDE_LEFT = `${ON_LEFT}<path d="M8.5 3 H14 M8.5 6 H14 M2 9.5 H14 M2 12.5 H10"/>`;
const BESIDE_RIGHT = `${ON_RIGHT}<path d="M2 3 H8 M2 6 H8 M2 9.5 H14 M2 12.5 H10"/>`;
const BELOW = '<path d="M2 11 H14 M2 14 H9"/>';
const CLEARANCE = `<path d="M1.5 8.7 H14.5" ${FAINT}/>`;

const CLEARED_LEFT = `${ON_LEFT}${CLEARANCE}${BELOW}`;
const CLEARED_RIGHT = `${ON_RIGHT}${CLEARANCE}${BELOW}`;

/** The values of `float`: a box pinned to a side with the text running around it. */
export const FLOATS = new Map<string, Drawing>([
  ["left", BESIDE_LEFT],
  ["inline-start", BESIDE_LEFT],
  ["right", BESIDE_RIGHT],
  ["inline-end", BESIDE_RIGHT],
  ["none", `${floating({ x: 2 })}<path d="M2 9.5 H14 M2 12.5 H14 M8.5 4.5 H14"/>`]
]);

/** The values of `clear`: the line that has to start below the floats it names. */
export const CLEARS = new Map<string, Drawing>([
  ["none", BESIDE_LEFT],
  ["left", CLEARED_LEFT],
  ["inline-start", CLEARED_LEFT],
  ["right", CLEARED_RIGHT],
  ["inline-end", CLEARED_RIGHT],
  ["both", `${ON_LEFT}${ON_RIGHT}${CLEARANCE}${BELOW}`]
]);
