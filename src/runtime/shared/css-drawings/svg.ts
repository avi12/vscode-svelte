const NAMESPACE = "http://www.w3.org/2000/svg";
const VIEW = 16;
const STROKE = 1.4;

/** The line every drawing is made of: a 16 by 16 grid, round ends, the editor's text color. */
const STROKE_STYLE = `fill="none" stroke="currentColor" stroke-width="${STROKE}" stroke-linecap="round" stroke-linejoin="round"`;

/** One value's picture: the markup inside the `<svg>`, drawn on a 16 by 16 grid with `currentColor`. */
export type Drawing = string;

/** The faint part of a drawing: a frame, a ghost, a guide. */
export const FAINT = 'opacity=".35"';

/** The same picture turned around the middle of the grid. */
export function rotated({ drawing, degrees }: { drawing: Drawing; degrees: number }) {
  return `<g transform="rotate(${degrees} 8 8)">${drawing}</g>`;
}

/** A drawing as a 16 by 16 icon in the given text color, which an image cannot inherit from the editor. */
export function iconSvg({ drawing, foreground }: { drawing: Drawing; foreground: string }) {
  return `<svg xmlns="${NAMESPACE}" width="${VIEW}" height="${VIEW}" viewBox="0 0 ${VIEW} ${VIEW}" color="${foreground}" ${STROKE_STYLE}>${drawing}</svg>`;
}
