import { FRAME, rect, rects } from "./shapes.ts";
import { FAINT } from "./svg.ts";
import type { Drawing } from "./svg.ts";

const FLEX = `${FRAME}${rects([
  {
    x: 3,
    y: 3.5,
    width: 2.6,
    height: 9
  },
  {
    x: 6.7,
    y: 3.5,
    width: 2.6,
    height: 9
  },
  {
    x: 10.4,
    y: 3.5,
    width: 2.6,
    height: 9
  }
])}`;

const INLINE_FLEX = `<rect x="1" y="3.5" width="14" height="9" ${FAINT}/>${rects([
  {
    x: 2.5,
    y: 5,
    width: 3,
    height: 6
  },
  {
    x: 6.5,
    y: 5,
    width: 3,
    height: 6
  },
  {
    x: 10.5,
    y: 5,
    width: 3,
    height: 6
  }
])}`;

const INLINE_GRID = `<rect x="1" y="3" width="14" height="10" ${FAINT}/>${rects([
  {
    x: 2.5,
    y: 4.5,
    width: 5,
    height: 3
  },
  {
    x: 8.5,
    y: 4.5,
    width: 5,
    height: 3
  },
  {
    x: 2.5,
    y: 8.5,
    width: 5,
    height: 3
  },
  {
    x: 8.5,
    y: 8.5,
    width: 5,
    height: 3
  }
])}`;

const GRID = `${FRAME}${rects([
  {
    x: 3,
    y: 3,
    width: 4.5,
    height: 4.5
  },
  {
    x: 8.5,
    y: 3,
    width: 4.5,
    height: 4.5
  },
  {
    x: 3,
    y: 8.5,
    width: 4.5,
    height: 4.5
  },
  {
    x: 8.5,
    y: 8.5,
    width: 4.5,
    height: 4.5
  }
])}`;

const TABLE = '<path d="M2 2 H14 V14 H2 Z M2 6 H14 M2 10 H14 M8 2 V14"/>';

const FILL = 'fill="currentColor" fill-opacity=".5" stroke="none"';

function tablePart(shape: Drawing) {
  return `${shape}<path d="M2 2 H14 V14 H2 Z M2 6 H14 M2 10 H14 M8 2 V14" ${FAINT}/>`;
}

const TEXT = 'font-family="sans-serif" text-anchor="middle" fill="currentColor" stroke="none"';
const RUBY_BASE = `<text x="8" y="14" font-size="9" ${TEXT}>A</text>`;
const RUBY_TEXT = `<text x="8" y="6" font-size="5.5" ${TEXT}>a</text>`;
const RUBY_BASES = `<text x="4.8" y="14" font-size="8" ${TEXT}>A</text><text x="11.2" y="14" font-size="8" ${TEXT}>A</text>`;
const RUBY_TEXTS = `<text x="4.8" y="6" font-size="5" ${TEXT}>a</text><text x="11.2" y="6" font-size="5" ${TEXT}>a</text>`;

/** The older spellings of `flex` and `inline-flex`, which draw what the current ones do. */
const FLEX_ALIASES = ["flexbox", "-moz-box", "-webkit-box"] as const;
const INLINE_FLEX_ALIASES = ["inline-flexbox", "-moz-inline-box", "-webkit-inline-box"] as const;

/** The values of `display`, each as a few boxes laid out the way the value lays them out. */
export const DISPLAYS = new Map<string, Drawing>([
  [
    "block",
    `${rect({
      x: 2,
      y: 2,
      width: 12,
      height: 3.2
    })}${rect({
      x: 2,
      y: 6.4,
      width: 12,
      height: 3.2
    })}${rect({
      x: 2,
      y: 10.8,
      width: 12,
      height: 3.2
    })}`
  ],
  ["inline", '<path d="M1.5 8 H5 M6.5 8 H9.5 M11 8 H14.5"/>'],
  [
    "inline-block",
    `${rect({
      x: 1.5,
      y: 5.5,
      width: 4,
      height: 5
    })}${rect({
      x: 6.5,
      y: 5.5,
      width: 4,
      height: 5
    })}<path d="M12 8 H14.5"/>`
  ],
  ["flex", FLEX],
  ["inline-flex", INLINE_FLEX],
  ["grid", GRID],
  ["inline-grid", INLINE_GRID],
  ["table", TABLE],
  [
    "list-item",
    '<circle cx="3" cy="3.5" r="1" fill="currentColor"/><circle cx="3" cy="8" r="1" fill="currentColor"/><circle cx="3" cy="12.5" r="1" fill="currentColor"/><path d="M6.5 3.5 H14 M6.5 8 H14 M6.5 12.5 H14"/>'
  ],
  [
    "flow-root",
    `<rect x="2" y="2" width="12" height="9"/>${rect({
      x: 4,
      y: 4,
      width: 8,
      height: 5
    })}<path d="M2 13.5 H14"/>`
  ],
  [
    "contents",
    `<rect x="1.5" y="1.5" width="13" height="13" stroke-dasharray="1.2 2.2" ${FAINT}/>${rects([
      {
        x: 4,
        y: 4.5,
        width: 3.5,
        height: 7
      },
      {
        x: 8.5,
        y: 4.5,
        width: 3.5,
        height: 7
      }
    ])}`
  ],
  ...FLEX_ALIASES.map(keyword => [keyword, FLEX] as const),
  ...INLINE_FLEX_ALIASES.map(keyword => [keyword, INLINE_FLEX] as const),
  ["inline-table", TABLE],
  [
    "table-caption",
    `<rect x="2" y="1" width="12" height="3" ${FILL}/><path d="M2 5.5 H14 V14 H2 Z M2 8.5 H14 M2 11.5 H14 M8 5.5 V14" ${FAINT}/>`
  ],
  ["table-row-group", tablePart(`<rect x="2" y="6" width="12" height="8" ${FILL}/>`)],
  ["table-header-group", tablePart(`<rect x="2" y="2" width="12" height="4" ${FILL}/>`)],
  ["table-footer-group", tablePart(`<rect x="2" y="10" width="12" height="4" ${FILL}/>`)],
  ["table-row", tablePart(`<rect x="2" y="6" width="12" height="4" ${FILL}/>`)],
  ["table-cell", tablePart(`<rect x="2" y="6" width="6" height="4" ${FILL}/>`)],
  ["table-column", tablePart(`<rect x="2" y="2" width="6" height="12" ${FILL}/>`)],
  ["table-column-group", tablePart('<rect x="1" y="1" width="8" height="14" stroke-dasharray="1.6 1.6"/>')],
  ["ruby", `${RUBY_TEXT}${RUBY_BASE}`],
  ["ruby-base", `<rect x="3" y="6.5" width="10" height="7.5"/>${RUBY_BASE}`],
  ["ruby-text", `<rect x="3" y="1.5" width="10" height="5.5"/>${RUBY_TEXT}`],
  ["ruby-base-container", `<rect x="1.5" y="6.5" width="13" height="7.5"/>${RUBY_BASES}`],
  ["ruby-text-container", `<rect x="1.5" y="1.5" width="13" height="5.5"/>${RUBY_TEXTS}`],
  ["run-in", '<path d="M2 4.5 H5.5" stroke-width="2.6"/><path d="M7 4.5 H14 M2 8.5 H14 M2 12.5 H9"/>'],
  ["flow", `${FRAME}<path d="M3.5 5.5 H12.5 M3.5 8 H12.5 M3.5 10.5 H9"/>`],
  ["inline-list-item", '<circle cx="3.5" cy="8" r="1" fill="currentColor"/><path d="M6 8 H14.5"/>'],
  ["none", `<rect x="2.5" y="2.5" width="11" height="11" stroke-dasharray="1.2 2.4" ${FAINT}/>`]
]);
