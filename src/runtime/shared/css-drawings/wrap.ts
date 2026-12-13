import { FAINT } from "./svg.ts";
import type { Drawing } from "./svg.ts";

const EDGE = `<path d="M11.5 2 V14" ${FAINT}/>`;
const WRAPPED = `${EDGE}<path d="M2 3.5 H10 M2 7 H9 M2 10.5 H10 M2 14 H6"/>`;
const RUNNING_ON = `${EDGE}<path d="M2 8 H15"/>`;
const OVERRUNNING = `${EDGE}<path d="M2 5 H15 M2 11 H8"/>`;
const BROKEN = `${EDGE}<path d="M2 5 H11 M2 9 H8"/>`;
const HYPHEN = '<path d="M12.2 5 H13.8"';
const BALANCED = `${EDGE}<path d="M3.5 4 H10 M3.5 8 H10 M3.5 12 H10"/>`;

/** The values of `white-space`: lines in a narrow box that wrap, keep their spaces or run on. */
export const WHITE_SPACES = new Map<string, Drawing>([
  ["normal", WRAPPED],
  ["nowrap", RUNNING_ON],
  ["pre", `${EDGE}<path d="M2 5 H5 M8 5 H15 M2 11 H13"/>`],
  ["pre-wrap", `${EDGE}<path d="M2 3.5 H4 M6 3.5 H10 M2 7 H3.5 M6.5 7 H9 M2 10.5 H10 M2 14 H6"/>`],
  ["pre-line", `${EDGE}<path d="M2 3.5 H10 M2 7 H6 M2 10.5 H10 M2 14 H8"/>`]
]);

/** The values of `word-break`: a long word that runs past the edge or is cut at it. */
export const WORD_BREAKS = new Map<string, Drawing>([
  ["normal", OVERRUNNING],
  ["keep-all", OVERRUNNING],
  ["break-all", BROKEN],
  ["break-word", BROKEN],
  ["auto-phrase", `${EDGE}<path d="M2 3.5 H7 M8.5 3.5 H10.5 M2 7 H5 M6.5 7 H10"/>`]
]);

/** The values of `overflow-wrap`. */
export const OVERFLOW_WRAPS = new Map<string, Drawing>([
  ["normal", OVERRUNNING],
  ["break-word", BROKEN],
  ["anywhere", BROKEN]
]);

/** The values of `hyphens`: a word cut at the edge with a hyphen, with one only where it is marked, or with none. */
export const HYPHENS = new Map<string, Drawing>([
  ["none", OVERRUNNING],
  ["manual", `${BROKEN}${HYPHEN} opacity=".35"/>`],
  ["auto", `${BROKEN}${HYPHEN}/>`]
]);

/** The values of `text-wrap`, `text-wrap-mode` and `text-wrap-style`: lines that wrap, run on, or are shaped. */
export const TEXT_WRAPS = new Map<string, Drawing>([
  ["wrap", WRAPPED],
  ["nowrap", RUNNING_ON],
  ["balance", BALANCED],
  ["stable", `${WRAPPED}<path d="M13 14 H15" ${FAINT}/>`],
  ["pretty", `${EDGE}<path d="M2 3.5 H10 M2 7 H9 M2 10.5 H10 M2 14 H8"/>`]
]);

/** The values of `text-wrap-mode`. */
export const TEXT_WRAP_MODES = new Map<string, Drawing>([
  ["wrap", WRAPPED],
  ["nowrap", RUNNING_ON]
]);

/** The values of `text-wrap-style`. */
export const TEXT_WRAP_STYLES = new Map<string, Drawing>(
  [...TEXT_WRAPS].filter(([keyword]) => !TEXT_WRAP_MODES.has(keyword))
);
