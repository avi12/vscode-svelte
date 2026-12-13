import { rotated } from "./svg.ts";
import type { Drawing } from "./svg.ts";

const ARROW_PATH = "M4 2 L4 13 L7 10.2 L9 14.5 L10.8 13.7 L8.8 9.4 L12.5 9.4 Z";
const ARROW = `<path d="${ARROW_PATH}" fill="currentColor"/>`;
const SMALL_ARROW = `<path d="${ARROW_PATH}" fill="currentColor" transform="scale(0.78)"/>`;
const DOUBLE = "M8 1.5 V14.5 M4.8 4.7 L8 1.5 L11.2 4.7 M4.8 11.3 L8 14.5 L11.2 11.3";
const SINGLE = "M8 14.5 V3.5 M4.8 6.7 L8 3.5 L11.2 6.7 M4.5 1.5 H11.5";
const FOUR_WAY = `${DOUBLE} M1.5 8 H14.5 M4.7 4.8 L1.5 8 L4.7 11.2 M11.3 4.8 L14.5 8 L11.3 11.2`;
const HAND =
  "M6.2 8.5 V3.8 C6.2 2.6 8 2.6 8 3.8 V7.5 M8 7 C8 6 9.8 6 9.8 7.2 M9.8 7.6 C9.8 6.6 11.8 6.6 11.8 7.8 V10.5 C11.8 13 10.2 14.5 8.2 14.5 H7.8 C6.4 14.5 5.5 13.8 4.8 12.6 L3.2 9.9 C2.7 9 3.9 8.3 4.5 9 L6.2 10.8";
const NO_SIGN = "M3 3 L13 13 M8 1.8 A6.2 6.2 0 1 0 8.01 1.8";
const MAGNIFIER = "M6.8 2 A4.8 4.8 0 1 0 6.81 2 M10.3 10.3 L14.2 14.2";
const DOT = '<circle cx="8" cy="8" r="1" fill="currentColor"/>';
const QUARTER_TURN = 90;
const HALF_TURN = 180;
const DIAGONAL = 45;

function turned({ drawing, degrees }: { drawing: Drawing; degrees: number }) {
  return rotated({
    drawing: `<path d="${drawing}"/>`,
    degrees
  });
}

function badge(drawing: Drawing) {
  return `${SMALL_ARROW}<g transform="translate(6.5 6.5) scale(0.6)">${drawing}</g>`;
}

const RESIZE_BY_DIRECTION: readonly (readonly [string, number])[] = [
  ["n", 0],
  ["ne", DIAGONAL],
  ["e", QUARTER_TURN],
  ["se", QUARTER_TURN + DIAGONAL],
  ["s", HALF_TURN],
  ["sw", HALF_TURN + DIAGONAL],
  ["w", HALF_TURN + QUARTER_TURN],
  ["nw", HALF_TURN + QUARTER_TURN + DIAGONAL]
];

/** The values of `cursor`, each drawn as the pointer the browser shows. */
export const CURSORS = new Map<string, Drawing>([
  ["auto", ARROW],
  ["default", ARROW],
  ["none", '<circle cx="8" cy="8" r="6" stroke-dasharray="2 2.4"/>'],
  [
    "context-menu",
    `${SMALL_ARROW}<rect x="8" y="7.5" width="6.5" height="7" stroke-width="1.1"/><path d="M9.5 10 H13 M9.5 12 H13" stroke-width="1"/>`
  ],
  [
    "help",
    `${SMALL_ARROW}<text x="9" y="15" font-size="9" font-family="sans-serif" font-weight="bold" fill="currentColor" stroke="none">?</text>`
  ],
  ["pointer", `<path d="${HAND}"/>`],
  ["progress", `${SMALL_ARROW}<circle cx="11.5" cy="11.5" r="3" stroke-dasharray="3 1.6"/>`],
  [
    "wait",
    '<path d="M4 2 H12 M4 14 H12 M5 2 C5 7 8 7.5 8 8 C8 8.5 5 9 5 14 M11 2 C11 7 8 7.5 8 8 C8 8.5 11 9 11 14"/>'
  ],
  ["cell", '<path d="M6 1.5 H10 V6 H14.5 V10 H10 V14.5 H6 V10 H1.5 V6 H6 Z"/>'],
  ["crosshair", '<path d="M8 1.5 V14.5 M1.5 8 H14.5"/>'],
  ["text", '<path d="M5.5 2.5 H10.5 M8 2.5 V13.5 M5.5 13.5 H10.5"/>'],
  [
    "vertical-text",
    turned({
      drawing: "M5.5 2.5 H10.5 M8 2.5 V13.5 M5.5 13.5 H10.5",
      degrees: QUARTER_TURN
    })
  ],
  ["alias", `${SMALL_ARROW}<path d="M7 14 C7 10 10 9.5 13.5 10.5 M11.5 8.3 L13.8 10.5 L11.3 12.5"/>`],
  ["copy", badge('<path d="M5 0 V10 M0 5 H10"/>')],
  ["move", `<path d="${FOUR_WAY}"/>`],
  ["all-scroll", `<path d="${FOUR_WAY}"/>${DOT}`],
  ["no-drop", `${SMALL_ARROW}<g transform="translate(6.5 6.5) scale(0.6)"><path d="${NO_SIGN}"/></g>`],
  ["not-allowed", `<path d="${NO_SIGN}"/>`],
  [
    "grab",
    '<path d="M4 8 H12 V11 C12 13.2 10.4 14.5 8 14.5 C5.6 14.5 4 13.2 4 11 Z M5.4 8 V4.2 M7.3 8 V3 M9.2 8 V3.2 M11 8 V5"/>'
  ],
  [
    "grabbing",
    '<path d="M4 7.5 H12 V11 C12 13.2 10.4 14.5 8 14.5 C5.6 14.5 4 13.2 4 11 Z M5.4 7.5 V5.8 M7.3 7.5 V5.2 M9.2 7.5 V5.2 M11 7.5 V5.8"/>'
  ],
  ["zoom-in", `<path d="${MAGNIFIER} M4.5 6.8 H9.1 M6.8 4.5 V9.1"/>`],
  ["zoom-out", `<path d="${MAGNIFIER} M4.5 6.8 H9.1"/>`],
  ["col-resize", `<path d="M8 2 V14 M1.5 8 H5.5 M3.3 6 L1.5 8 L3.3 10 M14.5 8 H10.5 M12.7 6 L14.5 8 L12.7 10"/>`],
  [
    "row-resize",
    turned({
      drawing: "M8 2 V14 M1.5 8 H5.5 M3.3 6 L1.5 8 L3.3 10 M14.5 8 H10.5 M12.7 6 L14.5 8 L12.7 10",
      degrees: QUARTER_TURN
    })
  ],
  ["ns-resize", `<path d="${DOUBLE}"/>`],
  [
    "ew-resize",
    turned({
      drawing: DOUBLE,
      degrees: QUARTER_TURN
    })
  ],
  [
    "nesw-resize",
    turned({
      drawing: DOUBLE,
      degrees: DIAGONAL
    })
  ],
  [
    "nwse-resize",
    turned({
      drawing: DOUBLE,
      degrees: -DIAGONAL
    })
  ],
  ...RESIZE_BY_DIRECTION.map(
    ([direction, degrees]) =>
      [
        `${direction}-resize`,
        turned({
          drawing: SINGLE,
          degrees
        })
      ] as const
  )
]);
