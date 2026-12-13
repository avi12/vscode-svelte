import { FRAME, rect, rects } from "./shapes.ts";
import { FAINT, rotated } from "./svg.ts";
import type { Drawing } from "./svg.ts";

const QUARTER_TURN = 90;
const EYE = '<path d="M1.2 8 C3.2 4.2 12.8 4.2 14.8 8 C12.8 11.8 3.2 11.8 1.2 8 Z"/><circle cx="8" cy="8" r="2"/>';
const OVERFLOW_FRAME = '<rect x="3" y="3" width="10" height="10"/>';
const SCROLLBAR = '<path d="M11 5 V11" opacity=".35"/>';
const THUMB = '<path d="M11 5 V8.5" stroke-width="2.2"/>';

const ITEM_WIDTH = 2;
const ITEM_TOP = 5;
const ITEM_HEIGHT = 6;
const ITEM_XS = {
  start: [2.5, 5.3, 8.1],
  end: [5.9, 8.7, 11.5],
  center: [4.2, 7, 9.8],
  between: [2.5, 7, 11.5],
  around: [3.33, 7, 10.67],
  evenly: [3.75, 7, 10.25],
  stretch: [2.5, 6.7, 10.9]
} as const;
const STRETCHED_WIDTH = 3;

function row({ xs, width = ITEM_WIDTH }: { xs: readonly number[]; width?: number }) {
  return `<rect x="1.5" y="2.5" width="13" height="11" ${FAINT}/>${rects(
    xs.map(x => ({
      x,
      y: ITEM_TOP,
      width,
      height: ITEM_HEIGHT
    }))
  )}`;
}

const ALIGN_HEIGHTS = [3, 5, 4] as const;
const ALIGN_XS = [3.2, 6.8, 10.4] as const;

function aligned({ top, isStretched = false }: { top: (height: number) => number; isStretched?: boolean }) {
  return `<rect x="1.5" y="2" width="13" height="12" ${FAINT}/>${rects(
    ALIGN_XS.map((x, index) => {
      const height = isStretched ? 10 : (ALIGN_HEIGHTS[index] ?? 0);
      return {
        x,
        y: top(height),
        width: ITEM_WIDTH,
        height
      };
    })
  )}`;
}

const FLOW = rects([
  {
    x: 2,
    y: 4,
    width: 3,
    height: 5
  },
  {
    x: 6.5,
    y: 4,
    width: 3,
    height: 5
  },
  {
    x: 11,
    y: 4,
    width: 3,
    height: 5
  }
]);
const ARROW_FORWARD = '<path d="M2 12.5 H14 M11.6 10.5 L14 12.5 L11.6 14.5"/>';
const ARROW_BACKWARD = '<path d="M2 12.5 H14 M4.4 10.5 L2 12.5 L4.4 14.5"/>';

function tiles(points: readonly (readonly [number, number])[]) {
  return `${FRAME}${points
    .map(([x, y]) => `<rect x="${x}" y="${y}" width="3" height="3" fill="currentColor" stroke="none"/>`)
    .join("")}`;
}

const LEFT = "M2 3 H14 M2 6.5 H10 M2 10 H13 M2 13.5 H8";

/** The values of `position`, each as a box in the page it is placed in. */
export const POSITIONS = new Map<string, Drawing>([
  [
    "static",
    `${FRAME}${rect({
      x: 3.5,
      y: 3.5,
      width: 5,
      height: 3.5
    })}<path d="M3.5 10 H12.5"/>`
  ],
  [
    "relative",
    `${FRAME}<rect x="3.5" y="3.5" width="5" height="3.5" stroke-dasharray="1.4 1.4" ${FAINT}/>${rect({
      x: 6.5,
      y: 6,
      width: 5,
      height: 3.5
    })}`
  ],
  [
    "absolute",
    `${FRAME}${rect({
      x: 8,
      y: 6,
      width: 5,
      height: 3.5
    })}<path d="M13 7.7 H14.5 M10.5 9.5 V14.5" ${FAINT}/>`
  ],
  [
    "fixed",
    `<rect x="1.5" y="1.5" width="13" height="13" stroke-width="2.2"/>${rect({
      x: 8.5,
      y: 3.5,
      width: 4,
      height: 3
    })}`
  ],
  [
    "sticky",
    `${FRAME}<rect x="3" y="1.5" width="10" height="3.2" fill="currentColor"/><path d="M3.5 8 H12.5 M3.5 11 H12.5" ${FAINT}/>`
  ]
]);

const OVERFLOW_VISIBLE = `${OVERFLOW_FRAME}<path d="M5 8 H15 M5 11 H15"/>`;
const OVERFLOW_CLIPPED = `${OVERFLOW_FRAME}<path d="M5 8 H11 M5 11 H11"/>`;

/** The values of `overflow`, each as content that does or does not run out of its box. */
export const OVERFLOWS = new Map<string, Drawing>([
  ["visible", OVERFLOW_VISIBLE],
  ["hidden", OVERFLOW_CLIPPED],
  ["-moz-hidden-unscrollable", OVERFLOW_CLIPPED],
  ["clip", OVERFLOW_CLIPPED],
  ["scroll", `${OVERFLOW_FRAME}${SCROLLBAR}${THUMB}<path d="M5 8 H9"/>`],
  ["auto", `${OVERFLOW_FRAME}${THUMB}<path d="M5 8 H9"/>`]
]);

/** The values of `visibility`: an eye, open, shut or faint. */
export const VISIBILITIES = new Map<string, Drawing>([
  ["visible", EYE],
  ["hidden", `${EYE}<path d="M2.5 13.5 L13.5 2.5"/>`],
  ["collapse", `<g ${FAINT}>${EYE}</g>`]
]);

const FLOW_ROW = `${FLOW}${ARROW_FORWARD}`;
const FLOW_ROW_REVERSE = `${FLOW}${ARROW_BACKWARD}`;

/** The values of `flex-direction`: the items and the way they run. */
export const FLEX_DIRECTIONS = new Map<string, Drawing>([
  ["row", FLOW_ROW],
  ["row-reverse", FLOW_ROW_REVERSE],
  [
    "column",
    rotated({
      drawing: FLOW_ROW,
      degrees: QUARTER_TURN
    })
  ],
  [
    "column-reverse",
    rotated({
      drawing: FLOW_ROW_REVERSE,
      degrees: QUARTER_TURN
    })
  ]
]);

/** The values of `justify-content`: three items along the main axis. */
export const JUSTIFICATIONS = new Map<string, Drawing>([
  ["flex-start", row({ xs: ITEM_XS.start })],
  ["start", row({ xs: ITEM_XS.start })],
  ["left", row({ xs: ITEM_XS.start })],
  ["flex-end", row({ xs: ITEM_XS.end })],
  ["end", row({ xs: ITEM_XS.end })],
  ["right", row({ xs: ITEM_XS.end })],
  ["center", row({ xs: ITEM_XS.center })],
  ["space-between", row({ xs: ITEM_XS.between })],
  ["space-around", row({ xs: ITEM_XS.around })],
  ["space-evenly", row({ xs: ITEM_XS.evenly })],
  [
    "stretch",
    row({
      xs: ITEM_XS.stretch,
      width: STRETCHED_WIDTH
    })
  ],
  ["normal", row({ xs: ITEM_XS.start })],
  ["baseline", `${row({ xs: ITEM_XS.start })}<path d="M2 ${ITEM_TOP + ITEM_HEIGHT} H14" ${FAINT}/>`]
]);

const TOP_PAD = 3;
const BOTTOM_EDGE = 13;
const MIDDLE = 8;
const HALF = 2;
const BASELINE = 9;
const START = aligned({ top: () => TOP_PAD });
const END = aligned({ top: height => BOTTOM_EDGE - height });
const STRETCH = aligned({
  top: () => TOP_PAD,
  isStretched: true
});
const LAST_BASELINE = BOTTOM_EDGE - 1;
const FIRST_BASELINED = `${aligned({ top: height => BASELINE - height })}<path d="M2 ${BASELINE} H14" ${FAINT}/>`;
const ANCHOR = '<rect x="10.5" y="5.5" width="3" height="5" fill="currentColor" fill-opacity=".5" stroke="none"/>';

/** The values of `align-items` and `align-self`: three items across the cross axis. */
export const ALIGNMENTS = new Map<string, Drawing>([
  ["flex-start", START],
  ["start", START],
  ["flex-end", END],
  ["end", END],
  ["center", aligned({ top: height => MIDDLE - height / HALF })],
  ["stretch", STRETCH],
  ["normal", STRETCH],
  ["self-start", START],
  ["self-end", END],
  ["baseline", FIRST_BASELINED],
  ["first", FIRST_BASELINED],
  ["last", `${aligned({ top: height => LAST_BASELINE - height })}<path d="M2 ${LAST_BASELINE} H14" ${FAINT}/>`],
  [
    "anchor-center",
    `<path d="M1.5 8 H14.5" ${FAINT}/>${ANCHOR}${rect({
      x: 2.5,
      y: 5.5,
      width: 6,
      height: 5
    })}`
  ]
]);

/** The values of `background-repeat`: the tiles of an image across a box. */
export const REPEATS = new Map<string, Drawing>([
  [
    "repeat",
    tiles([
      [2.5, 2.5],
      [6.5, 2.5],
      [10.5, 2.5],
      [2.5, 6.5],
      [6.5, 6.5],
      [10.5, 6.5],
      [2.5, 10.5],
      [6.5, 10.5],
      [10.5, 10.5]
    ])
  ],
  [
    "repeat-x",
    tiles([
      [2.5, 6.5],
      [6.5, 6.5],
      [10.5, 6.5]
    ])
  ],
  [
    "repeat-y",
    tiles([
      [6.5, 2.5],
      [6.5, 6.5],
      [6.5, 10.5]
    ])
  ],
  ["no-repeat", tiles([[2.5, 2.5]])],
  [
    "space",
    tiles([
      [2.5, 2.5],
      [10.5, 2.5],
      [2.5, 10.5],
      [10.5, 10.5]
    ])
  ],
  [
    "round",
    tiles([
      [2.5, 2.5],
      [6.5, 2.5],
      [10.5, 2.5],
      [2.5, 6.5],
      [6.5, 6.5],
      [10.5, 6.5]
    ])
  ]
]);

/** The values of `text-align`: lines of text against the edges. */
export const TEXT_ALIGNS = new Map<string, Drawing>([
  ["left", `<path d="${LEFT}"/>`],
  ["start", `<path d="${LEFT}"/>`],
  ["right", '<path d="M2 3 H14 M6 6.5 H14 M3 10 H14 M8 13.5 H14"/>'],
  ["end", '<path d="M2 3 H14 M6 6.5 H14 M3 10 H14 M8 13.5 H14"/>'],
  ["center", '<path d="M2 3 H14 M4 6.5 H12 M2.5 10 H13.5 M5 13.5 H11"/>'],
  ["justify", '<path d="M2 3 H14 M2 6.5 H14 M2 10 H14 M2 13.5 H9"/>'],
  ["match-parent", `${FRAME}<path d="M4 4.5 H12 M4 8 H10 M4 11.5 H11"/>`]
]);

/** The values of `text-overflow`: a line that is cut off, or cut off with dots. */
export const TEXT_OVERFLOWS = new Map<string, Drawing>([
  ["clip", '<path d="M2 8 H10.5"/><path d="M12 4 V12" opacity=".35"/>'],
  [
    "ellipsis",
    '<path d="M2 8 H9"/><circle cx="11" cy="8" r=".6" fill="currentColor"/><circle cx="13" cy="8" r=".6" fill="currentColor"/>'
  ]
]);
