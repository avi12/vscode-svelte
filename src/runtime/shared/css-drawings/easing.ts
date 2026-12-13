import type { Drawing } from "./svg.ts";

const BOX_START = 2;
const BOX_SIZE = 12;
const BOX_END = BOX_START + BOX_SIZE;
const AXES = '<path d="M2 14 H14 M2 14 V2" opacity=".35"/>';

type Bezier = readonly [number, number, number, number];

/** The four numbers of each keyword's `cubic-bezier(x1, y1, x2, y2)`, as the CSS specification gives them. */
const BEZIERS: readonly (readonly [string, Bezier])[] = [
  ["linear", [0, 0, 1, 1]],
  ["ease", [0.25, 0.1, 0.25, 1]],
  ["ease-in", [0.42, 0, 1, 1]],
  ["ease-out", [0, 0, 0.58, 1]],
  ["ease-in-out", [0.42, 0, 0.58, 1]]
];

function pointOf({ x, y }: { x: number; y: number }) {
  return `${BOX_START + x * BOX_SIZE} ${BOX_END - y * BOX_SIZE}`;
}

function curve([firstX, firstY, secondX, secondY]: Bezier) {
  return `${AXES}<path d="M${pointOf({
    x: 0,
    y: 0
  })} C${pointOf({
    x: firstX,
    y: firstY
  })} ${pointOf({
    x: secondX,
    y: secondY
  })} ${pointOf({
    x: 1,
    y: 1
  })}"/>`;
}

/** The values of `transition-timing-function` and `animation-timing-function`, each as the curve of progress over time. */
export const EASINGS = new Map<string, Drawing>([
  ...BEZIERS.map(([keyword, bezier]) => [keyword, curve(bezier)] as const),
  ["step-start", `${AXES}<path d="M2 14 V2 H14"/>`],
  ["step-end", `${AXES}<path d="M2 14 H14 V2"/>`]
]);
