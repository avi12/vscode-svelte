// Draws a cursor for the hover and the line: the image at its real size with its hotspot marked, and the keyword it
// falls back to. Every drawing is an SVG, so it takes the colors it is given and nothing else

const NAMESPACE = "http://www.w3.org/2000/svg";
const MARK = "#ff2d55";
const FRAME = "#888888";
const PAD = 4;
const INLINE_SIZE = 14;
const MARK_RADIUS = 2.5;
const MARK_ARM = 5;
const PIXEL_CENTER = 0.5;
const SHAPE_VIEW = 24;
const ARROW = "M5 3 L5 19 L9.5 15 L12.5 21 L15 20 L12 14 L18 14 Z";
const ARROWS =
  "M12 2 V22 M2 12 H22 M12 2 L9 5 M12 2 L15 5 M12 22 L9 19 M12 22 L15 19 M2 12 L5 9 M2 12 L5 15 M22 12 L19 9 M22 12 L19 15";

/** The drawing of each keyword a browser knows, for the ones that matter as a fallback. */
const KEYWORD_SHAPES = new Map<string, string>([
  ["auto", `<path d="${ARROW}" fill="currentColor"/>`],
  ["default", `<path d="${ARROW}" fill="currentColor"/>`],
  [
    "pointer",
    `<path d="M9 4 Q9 2 10.5 2 Q12 2 12 4 V10 Q12 9 13.5 9 Q15 9 15 10 Q15 9.5 16.5 9.5 Q18 9.5 18 11 V17 Q18 21 14 21 H11.5 Q9.5 21 8 19 L4.5 13.5 Q4 12 5.5 11.5 Q6.5 11.3 7 12 L9 14.5 Z"/>`
  ],
  ["text", `<path d="M9 3 H15 M12 3 V21 M9 21 H15"/>`],
  ["crosshair", `<path d="M12 2 V22 M2 12 H22"/>`],
  ["wait", `<path d="M7 3 H17 M7 21 H17 M8 3 Q8 11 12 12 Q16 11 16 3 M8 21 Q8 13 12 12 Q16 13 16 21"/>`],
  ["progress", `<path d="${ARROW}" fill="currentColor" transform="scale(0.8)"/><circle cx="17" cy="17" r="4"/>`],
  ["not-allowed", `<circle cx="12" cy="12" r="8"/><path d="M6.3 6.3 L17.7 17.7"/>`],
  ["move", `<path d="${ARROWS}"/>`],
  [
    "help",
    `<path d="${ARROW}" fill="currentColor" transform="scale(0.75)"/><text x="13" y="22" font-size="13" font-family="sans-serif" fill="currentColor" stroke="none">?</text>`
  ],
  ["grab", `<path d="M7 11 V8 M10 10 V5 M13 10 V5 M16 11 V8 M7 11 Q7 20 12 20 Q17 20 17 14 V11"/>`],
  ["grabbing", `<path d="M7 12 V10 M10 11 V8 M13 11 V8 M16 12 V10 M7 12 Q7 20 12 20 Q17 20 17 15 V12"/>`]
]);

/** The keywords `keywordSvg` has a drawing for. */
export function drawnKeywords() {
  return [...KEYWORD_SHAPES.keys()];
}

/** The SVG of a keyword cursor at `size` pixels, in `color`; `undefined` for a keyword with no drawing. */
export function keywordSvg({ keyword, size, color = FRAME }: { keyword: string; size: number; color?: string }) {
  const drawing = KEYWORD_SHAPES.get(keyword);
  return drawing === undefined
    ? undefined
    : `<svg xmlns="${NAMESPACE}" width="${size}" height="${size}" viewBox="0 0 ${SHAPE_VIEW} ${SHAPE_VIEW}" color="${color}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${drawing}</svg>`;
}

function mark(point: { x: number; y: number }) {
  const x = point.x + PIXEL_CENTER;
  const y = point.y + PIXEL_CENTER;
  return (
    `<circle cx="${x}" cy="${y}" r="${MARK_RADIUS}" fill="none" stroke="${MARK}"/>` +
    `<path d="M${x - MARK_ARM} ${y} H${x + MARK_ARM} M${x} ${y - MARK_ARM} V${y + MARK_ARM}" stroke="${MARK}"/>`
  );
}

/**
 * The cursor image at its real size on a frame, with its hotspot marked. `href` is a `data:` URI of the image, or
 * `undefined` for a format no browser draws (an `.ani`), which leaves the frame empty.
 *
 * @example
 * hotspotSvg({ href, width: 32, height: 32, hotspot: { x: 2, y: 3 } }); // '<svg ...><image .../><circle .../></svg>'
 */
export function hotspotSvg({
  href,
  width,
  height,
  hotspot
}: {
  href?: string | undefined;
  width: number;
  height: number;
  hotspot: {
    x: number;
    y: number;
  };
}) {
  const outer = {
    width: width + PAD * 2,
    height: height + PAD * 2
  };
  const picture = href === undefined ? "" : `<image href="${href}" x="0" y="0" width="${width}" height="${height}"/>`;
  return (
    `<svg xmlns="${NAMESPACE}" width="${outer.width}" height="${outer.height}" viewBox="${-PAD} ${-PAD} ${outer.width} ${outer.height}">` +
    `<rect x="-0.5" y="-0.5" width="${width + 1}" height="${height + 1}" fill="none" stroke="${FRAME}" stroke-dasharray="2 2"/>${picture}<g stroke-width="1">${mark(hotspot)}</g></svg>`
  );
}

/** A binary image as a `data:` URI. */
export function bytesDataUri({ mime, bytes }: { mime: string; bytes: Uint8Array }) {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCodePoint(byte);
  }

  return `data:${mime};base64,${btoa(binary)}`;
}

/** An SVG as a `data:` URI, as a hover and a decoration can load. */
export function svgDataUri(svg: string) {
  return bytesDataUri({
    mime: "image/svg+xml",
    bytes: new TextEncoder().encode(svg)
  });
}

/**
 * The image shrunk into a square that fits a line of code: a decoration draws an image at its own size, so the scaling
 * is done by an SVG that holds it.
 *
 * @example
 * inlineSvg({ href, width: 32, height: 32 }); // '<svg width="14" height="14" viewBox="0 0 32 32">...</svg>'
 */
export function inlineSvg({ href, width, height }: { href: string; width: number; height: number }) {
  return `<svg xmlns="${NAMESPACE}" width="${INLINE_SIZE}" height="${INLINE_SIZE}" viewBox="0 0 ${Math.max(width, height)} ${Math.max(width, height)}"><image href="${href}" width="${width}" height="${height}"/></svg>`;
}
