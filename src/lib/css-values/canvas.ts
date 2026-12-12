export const WIDTH = 64;
export const HEIGHT = 40;
const NAMESPACE = "http://www.w3.org/2000/svg";
const FRAME = 'fill="none" stroke="#808080" stroke-opacity=".6"';
const SWATCH = 8;

/** A picture of a value: SVG markup in a box of {@link WIDTH} by {@link HEIGHT}; `defs` holds the gradients and filters it uses. */
export interface Picture {
  defs?: string;
  body: string;
}

let counter = 0;

/** A fresh element id, so two pictures in one popup never share a gradient or a filter. */
export function nextId(prefix: string) {
  counter += 1;
  return `${prefix}${counter}`;
}

/** The picture as a complete SVG document over a checkerboard, which shows how transparent a paint is, drawn `scale` times its 64 by 40 box (a popup draws it larger than an inlay). */
export function svgOf({ defs = "", body, scale = 1 }: Picture & { scale?: number | undefined }) {
  const checker = `<pattern id="c" width="${SWATCH * 2}" height="${SWATCH * 2}" patternUnits="userSpaceOnUse"><rect width="${SWATCH * 2}" height="${SWATCH * 2}" fill="#ffffff"/><rect width="${SWATCH}" height="${SWATCH}" fill="#d0d0d0"/><rect x="${SWATCH}" y="${SWATCH}" width="${SWATCH}" height="${SWATCH}" fill="#d0d0d0"/></pattern>`;
  return `<svg xmlns="${NAMESPACE}" width="${WIDTH * scale}" height="${HEIGHT * scale}" viewBox="0 0 ${WIDTH} ${HEIGHT}"><defs>${checker}${defs}</defs><rect width="${WIDTH}" height="${HEIGHT}" fill="url(#c)"/>${body}<rect x=".5" y=".5" width="${WIDTH - 1}" height="${HEIGHT - 1}" ${FRAME}/></svg>`;
}
