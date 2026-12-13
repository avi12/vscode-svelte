import { BEHAVIORS, DIRECTIONS, FILL_MODES, ITERATIONS, PLAY_STATES, TRANSITION_TARGETS } from "./animation.ts";
import { BACKGROUND_BLENDS, BLENDS } from "./blend.ts";
import { CURSORS } from "./cursors.ts";
import { DISPLAYS } from "./display.ts";
import { EASINGS } from "./easing.ts";
import { BACKGROUND_SIZES, OBJECT_FITS, POSITION_KEYWORDS } from "./fit.ts";
import { CLEARS, FLOATS } from "./float.ts";
import {
  ALIGNMENTS,
  FLEX_DIRECTIONS,
  JUSTIFICATIONS,
  OVERFLOWS,
  POSITIONS,
  REPEATS,
  TEXT_ALIGNS,
  TEXT_OVERFLOWS,
  VISIBILITIES
} from "./layout.ts";
import {
  BORDERS,
  DECORATION_LINES,
  DECORATION_STYLES,
  DECORATION_THICKNESSES,
  LINE_STYLES,
  LINE_WIDTHS,
  LIST_POSITIONS,
  LIST_STYLES,
  LIST_TYPES,
  OUTLINE_STYLES,
  OUTLINES
} from "./lines.ts";
import type { Drawing } from "./svg.ts";
import { FONT_SIZES, FONT_STRETCHES, FONT_STYLES, FONT_WEIGHTS, TEXT_TRANSFORMS } from "./text.ts";
import {
  HYPHENS,
  OVERFLOW_WRAPS,
  TEXT_WRAP_MODES,
  TEXT_WRAP_STYLES,
  TEXT_WRAPS,
  WHITE_SPACES,
  WORD_BREAKS
} from "./wrap.ts";

const SIDES = [
  "",
  "-top",
  "-right",
  "-bottom",
  "-left",
  "-block",
  "-inline",
  "-block-start",
  "-block-end",
  "-inline-start",
  "-inline-end"
] as const;

const ANIMATIONS = new Map<string, Drawing>([...EASINGS, ...DIRECTIONS, ...FILL_MODES, ...ITERATIONS, ...PLAY_STATES]);
const TRANSITIONS = new Map<string, Drawing>([...EASINGS, ...BEHAVIORS, ...TRANSITION_TARGETS]);
const DECORATIONS = new Map<string, Drawing>([...DECORATION_LINES, ...DECORATION_STYLES]);

/** Each property whose keywords have a picture, with the picture of each keyword. */
export const PROPERTY_PREVIEWS: ReadonlyMap<string, ReadonlyMap<string, Drawing>> = new Map([
  ["cursor", CURSORS],
  ...SIDES.flatMap(
    side =>
      [
        [`border${side}-style`, LINE_STYLES],
        [`border${side}`, BORDERS],
        [`border${side}-width`, LINE_WIDTHS]
      ] as const
  ),
  ["outline", OUTLINES],
  ["outline-width", LINE_WIDTHS],
  ["text-decoration-thickness", DECORATION_THICKNESSES],
  ["outline-style", OUTLINE_STYLES],
  ["text-decoration-style", DECORATION_STYLES],
  ["text-decoration-line", DECORATION_LINES],
  ["text-decoration", DECORATIONS],
  ["list-style-type", LIST_TYPES],
  ["list-style", LIST_STYLES],
  ["list-style-position", LIST_POSITIONS],
  ["transition-timing-function", EASINGS],
  ["animation-timing-function", EASINGS],
  ["transition", TRANSITIONS],
  ["animation", ANIMATIONS],
  ["animation-direction", DIRECTIONS],
  ["animation-fill-mode", FILL_MODES],
  ["animation-iteration-count", ITERATIONS],
  ["animation-play-state", PLAY_STATES],
  ["transition-behavior", BEHAVIORS],
  ["mix-blend-mode", BLENDS],
  ["background-blend-mode", BACKGROUND_BLENDS],
  ["object-fit", OBJECT_FITS],
  ["background-size", BACKGROUND_SIZES],
  ["object-position", POSITION_KEYWORDS],
  ["background-position", POSITION_KEYWORDS],
  ["float", FLOATS],
  ["clear", CLEARS],
  ["white-space", WHITE_SPACES],
  ["word-break", WORD_BREAKS],
  ["overflow-wrap", OVERFLOW_WRAPS],
  ["hyphens", HYPHENS],
  ["text-wrap", TEXT_WRAPS],
  ["text-wrap-mode", TEXT_WRAP_MODES],
  ["text-wrap-style", TEXT_WRAP_STYLES],
  ["font-stretch", FONT_STRETCHES],
  ["font-style", FONT_STYLES],
  ["font-weight", FONT_WEIGHTS],
  ["font-size", FONT_SIZES],
  ["text-transform", TEXT_TRANSFORMS],
  ["text-align", TEXT_ALIGNS],
  ["text-overflow", TEXT_OVERFLOWS],
  ["display", DISPLAYS],
  ["position", POSITIONS],
  ["overflow", OVERFLOWS],
  ["overflow-x", OVERFLOWS],
  ["overflow-y", OVERFLOWS],
  ["visibility", VISIBILITIES],
  ["flex-direction", FLEX_DIRECTIONS],
  ["justify-content", JUSTIFICATIONS],
  ["align-items", ALIGNMENTS],
  ["align-self", ALIGNMENTS],
  ["background-repeat", REPEATS]
]);
