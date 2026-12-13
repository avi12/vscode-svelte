import { FAINT } from "./svg.ts";
import type { Drawing } from "./svg.ts";

function arrow({ y, isForward }: { y: number; isForward: boolean }) {
  const top = y - 2;
  const bottom = y + 2;
  return isForward
    ? `<path d="M2 ${y} H14 M11.4 ${top} L14 ${y} L11.4 ${bottom}"/>`
    : `<path d="M14 ${y} H2 M4.6 ${top} L2 ${y} L4.6 ${bottom}"/>`;
}

const MIDDLE = 8;
const UPPER = 5;
const LOWER = 11;
const ALONG = arrow({
  y: MIDDLE,
  isForward: true
});
const BACK = arrow({
  y: MIDDLE,
  isForward: false
});
const TRACK = '<path d="M5 8 H11" stroke-width="3" stroke-linecap="butt"/>';
const EDGES = `<path d="M5 4.5 V11.5 M11 4.5 V11.5" ${FAINT}/>`;

/** The values of `animation-direction`: the way each run goes. */
export const DIRECTIONS = new Map<string, Drawing>([
  ["normal", ALONG],
  ["reverse", BACK],
  [
    "alternate",
    `${arrow({
      y: UPPER,
      isForward: true
    })}${arrow({
      y: LOWER,
      isForward: false
    })}`
  ],
  [
    "alternate-reverse",
    `${arrow({
      y: UPPER,
      isForward: false
    })}${arrow({
      y: LOWER,
      isForward: true
    })}`
  ]
]);

/** The values of `animation-fill-mode`: the timeline, and whether its first and last frames hold outside it. */
export const FILL_MODES = new Map<string, Drawing>([
  ["none", `${EDGES}${TRACK}`],
  ["forwards", `${EDGES}${TRACK}<path d="M11 8 H14.5" stroke-width="3" stroke-linecap="butt"/>`],
  ["backwards", `${EDGES}${TRACK}<path d="M1.5 8 H5" stroke-width="3" stroke-linecap="butt"/>`],
  ["both", `${EDGES}<path d="M1.5 8 H14.5" stroke-width="3" stroke-linecap="butt"/>`]
]);

/** The value of `animation-iteration-count` that is a keyword. */
export const ITERATIONS = new Map<string, Drawing>([
  ["infinite", '<path d="M8 8 C6 4.5 2 4.5 2 8 S6 11.5 8 8 S14 11.5 14 8 S10 4.5 8 8"/>']
]);

/** The values of `animation-play-state`. */
export const PLAY_STATES = new Map<string, Drawing>([
  ["running", '<path d="M5 3 L12 8 L5 13 Z"/>'],
  ["paused", '<path d="M5.5 3 V13 M10.5 3 V13" stroke-width="2.4"/>']
]);

/** The values of `transition-behavior`: a value that eases between two states, or one that flips at once. */
export const BEHAVIORS = new Map<string, Drawing>([
  ["normal", '<path d="M2 13 L14 3"/>'],
  ["allow-discrete", '<path d="M2 13 H8 V3 H14"/>']
]);

/** What `transition` takes beyond easing: the properties it covers, and none. */
export const TRANSITION_TARGETS = new Map<string, Drawing>([
  ["all", '<path d="M3 4 H13 M3 8 H13 M3 12 H13"/>'],
  ["none", `<path d="M3 8 H13" ${FAINT}/>`]
]);
