import { FRAME, rect } from "./shapes.ts";
import { FAINT } from "./svg.ts";
import type { Drawing } from "./svg.ts";

const BOX = '<rect x="1.5" y="3.5" width="13" height="9"/>';
const PICTURE = 'fill="currentColor" fill-opacity=".4"';

function picture({ x, y, width, height }: { x: number; y: number; width: number; height: number }) {
  return `<rect x="${x}" y="${y}" width="${width}" height="${height}" ${PICTURE}/>`;
}

const FILL = `${BOX}${picture({
  x: 1.5,
  y: 3.5,
  width: 13,
  height: 9
})}`;
const CONTAIN = `${BOX}${picture({
  x: 4.5,
  y: 3.5,
  width: 7,
  height: 9
})}`;
const COVER = `<rect x="0.5" y="1.5" width="15" height="13" ${FAINT}/>${BOX}${picture({
  x: 1.5,
  y: 3.5,
  width: 13,
  height: 9
})}`;
const NATURAL = `${BOX}${picture({
  x: 5.5,
  y: 5.5,
  width: 5,
  height: 5
})}`;

/** The values of `object-fit`: a picture in its frame, stretched, fitted, cropped or left alone. */
export const OBJECT_FITS = new Map<string, Drawing>([
  ["fill", FILL],
  ["contain", CONTAIN],
  ["cover", COVER],
  ["none", NATURAL],
  ["scale-down", `${NATURAL}<path d="M2.6 8 H4.2 M13.4 8 H11.8" ${FAINT}/>`]
]);

/** The values of `background-size` that are keywords. */
export const BACKGROUND_SIZES = new Map<string, Drawing>([
  ["auto", NATURAL],
  ["contain", CONTAIN],
  ["cover", COVER]
]);

const DOT_SIZE = 3;

function placed({ x, y }: { x: number; y: number }) {
  return `${FRAME}${rect({
    x,
    y,
    width: DOT_SIZE,
    height: DOT_SIZE
  })}`;
}

const NEAR = 2.5;
const MIDDLE = 6.5;
const FAR = 10.5;

/** The values of `object-position` and `background-position`: a small box at the place the keyword names. */
export const POSITION_KEYWORDS = new Map<string, Drawing>([
  [
    "left",
    placed({
      x: NEAR,
      y: MIDDLE
    })
  ],
  [
    "center",
    placed({
      x: MIDDLE,
      y: MIDDLE
    })
  ],
  [
    "right",
    placed({
      x: FAR,
      y: MIDDLE
    })
  ],
  [
    "top",
    placed({
      x: MIDDLE,
      y: NEAR
    })
  ],
  [
    "bottom",
    placed({
      x: MIDDLE,
      y: FAR
    })
  ]
]);
