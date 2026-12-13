import { FAINT } from "./svg.ts";

/** The faint frame most layout drawings sit in. */
export const FRAME = `<rect x="1.5" y="1.5" width="13" height="13" ${FAINT}/>`;

/** One box as a drawing. */
export function rect({ x, y, width, height }: { x: number; y: number; width: number; height: number }) {
  return `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx=".6"/>`;
}

/** Several boxes as one drawing. */
export function rects(
  boxes: readonly {
    x: number;
    y: number;
    width: number;
    height: number;
  }[]
) {
  return boxes.map(box => rect(box)).join("");
}
