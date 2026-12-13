import { FAINT } from "./svg.ts";
import type { Drawing } from "./svg.ts";

const HEAVY = 'stroke-width="2.6"';
const DASH = 'stroke-dasharray="3.2 2.4" stroke-linecap="butt"';
const DOTS = 'stroke-dasharray="0.1 3.2"';
const SQUIGGLE = "M1.5 14 Q3 12 4.5 14 T7.5 14 T10.5 14 T13.5 14";
const WAVE = "M1 8 Q2.9 4.6 4.8 8 T8.6 8 T12.4 8 T16.2 8";
const SOLID = `<path d="M1.5 8 H14.5" ${HEAVY}/>`;
const DASHED = `<path d="M1 8 H15" ${HEAVY} ${DASH}/>`;
const DOTTED = `<path d="M2 8 H14" ${HEAVY} ${DOTS}/>`;
const DOUBLE = '<path d="M1.5 5.8 H14.5 M1.5 10.2 H14.5"/>';
const GROOVE = `<path d="M1.5 6.8 H14.5"/><path d="M1.5 9.4 H14.5" ${FAINT}/>`;
const RIDGE = `<path d="M1.5 6.8 H14.5" ${FAINT}/><path d="M1.5 9.4 H14.5"/>`;
const INSET = `<path d="M2 14 V2 H14" ${HEAVY}/><path d="M2 14 H14 V2" ${HEAVY} ${FAINT}/>`;
const OUTSET = `<path d="M2 14 V2 H14" ${HEAVY} ${FAINT}/><path d="M2 14 H14 V2" ${HEAVY}/>`;
const NOTHING = `<rect x="2.5" y="2.5" width="11" height="11" stroke-dasharray="1 2.4" ${FAINT}/>`;
const FOCUS_RING =
  '<rect x="2.5" y="2.5" width="11" height="11" rx="2.5"/><rect x="5.5" y="5.5" width="5" height="5" rx="1" opacity=".4"/>';
const LETTER =
  '<text x="8" y="11.5" font-size="10" font-family="sans-serif" text-anchor="middle" fill="currentColor" stroke="none">A</text>';

/** The values of `border-style`, `outline-style` and the like, each drawn as a stretch of that line. */
export const LINE_STYLES = new Map<string, Drawing>([
  ["none", NOTHING],
  ["hidden", NOTHING],
  ["solid", SOLID],
  ["dashed", DASHED],
  ["dotted", DOTTED],
  ["double", DOUBLE],
  ["groove", GROOVE],
  ["ridge", RIDGE],
  ["inset", INSET],
  ["outset", OUTSET]
]);

const INVERT = '<rect x="2.5" y="2.5" width="11" height="11"/><path d="M8 2.5 H2.5 V13.5 H8 Z" fill="currentColor"/>';

/** `outline-style` has the browser's own focus ring on top of the line styles. */
export const OUTLINE_STYLES = new Map<string, Drawing>([...LINE_STYLES, ["auto", FOCUS_RING]]);

const WIDTHS = [
  ["thin", 1],
  ["medium", 2.4],
  ["thick", 4]
] as const;

/** The values of `border-width` and `outline-width`: the line at the width each keyword stands for. */
export const LINE_WIDTHS = new Map<string, Drawing>(
  WIDTHS.map(([keyword, width]) => [keyword, `<path d="M1.5 8 H14.5" stroke-width="${width}"/>`] as const)
);

/** The values of `border`: a line style or a width. */
export const BORDERS = new Map<string, Drawing>([...LINE_STYLES, ...LINE_WIDTHS]);

/** The values of `outline`: a line style, a width, or the color that inverts what is under it. */
export const OUTLINES = new Map<string, Drawing>([...OUTLINE_STYLES, ["invert", INVERT], ...LINE_WIDTHS]);

/** The values of `text-decoration-thickness`: the line under a letter at the width the font or the browser picks. */
export const DECORATION_THICKNESSES = new Map<string, Drawing>([
  ["auto", `${LETTER}<path d="M2.5 14 H13.5" stroke-width="2"/>`],
  ["from-font", `${LETTER}<path d="M2.5 14 H13.5" stroke-width="1"/>`]
]);

/** The values of `text-decoration-style`: the line the decoration is drawn with. */
export const DECORATION_STYLES = new Map<string, Drawing>([
  ["none", NOTHING],
  ["solid", SOLID],
  ["double", DOUBLE],
  ["dotted", DOTTED],
  ["dashed", DASHED],
  ["wavy", `<path d="${WAVE}"/>`]
]);

/** The values of `text-decoration-line`: a letter with the line through, over or under it. */
export const DECORATION_LINES = new Map<string, Drawing>([
  ["none", LETTER],
  ["underline", `${LETTER}<path d="M2.5 14 H13.5"/>`],
  ["overline", `${LETTER}<path d="M2.5 2 H13.5"/>`],
  ["line-through", `${LETTER}<path d="M2.5 8 H13.5"/>`],
  ["blink", `${LETTER}<path d="M2.5 3 L4.5 5 M13.5 3 L11.5 5 M8 1.2 V3"/>`],
  ["spelling-error", `${LETTER}<path d="${SQUIGGLE}"/>`],
  ["grammar-error", `${LETTER}<path d="${SQUIGGLE}" stroke-dasharray="2.4 1.4"/>`]
]);

function marker(drawing: Drawing) {
  return `${drawing}<path d="M7.5 8 H14.5"/>`;
}

function numbered(text: string) {
  return marker(
    `<text x="1.5" y="11.2" font-size="8" font-family="sans-serif" fill="currentColor" stroke="none">${text}</text>`
  );
}

/** The values of `list-style-type`: the marker beside a line. */
export const LIST_TYPES = new Map<string, Drawing>([
  ["none", `<path d="M4 8 H14.5"/>`],
  ["disc", marker('<circle cx="4" cy="8" r="2.2" fill="currentColor" stroke="none"/>')],
  ["circle", marker('<circle cx="4" cy="8" r="2"/>')],
  ["square", marker('<rect x="2" y="6" width="4" height="4" fill="currentColor" stroke="none"/>')],
  ["decimal", numbered("1.")],
  ["decimal-leading-zero", numbered("01")],
  ["lower-alpha", numbered("a.")],
  ["lower-latin", numbered("a.")],
  ["upper-alpha", numbered("A.")],
  ["upper-latin", numbered("A.")],
  ["lower-roman", numbered("i.")],
  ["upper-roman", numbered("I.")],
  ["lower-greek", numbered("α.")],
  ["armenian", numbered("Ա.")],
  ["georgian", numbered("ა.")]
]);

/** The values of `list-style-position`: the marker inside the box of the text or outside it. */
export const LIST_POSITIONS = new Map<string, Drawing>([
  [
    "inside",
    `<rect x="2" y="3" width="12" height="10" ${FAINT}/><circle cx="5" cy="8" r="1.2" fill="currentColor" stroke="none"/><path d="M7.5 8 H12"/>`
  ],
  [
    "outside",
    `<rect x="6" y="3" width="8.5" height="10" ${FAINT}/><circle cx="3" cy="8" r="1.2" fill="currentColor" stroke="none"/><path d="M8 8 H12.5"/>`
  ]
]);

/** The values of `list-style`: a marker or its position. */
export const LIST_STYLES = new Map<string, Drawing>([...LIST_TYPES, ...LIST_POSITIONS]);
