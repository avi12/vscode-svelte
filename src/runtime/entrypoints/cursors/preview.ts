// What the hover and the line show of one cursor value, from the image already read: pure, so a test can count and
// compare it without VS Code
import { bytesDataUri, hotspotSvg, inlineSvg, keywordSvg, svgDataUri } from "./drawing.ts";
import { cursorImageInfo, mimeOf } from "./image-info.ts";
import type { CursorImageKind } from "./image-info.ts";

const FALLBACK_SIZE = 24;

/** The cursor image a value names, once read. */
export interface CursorImage {
  kind: CursorImageKind;
  bytes: Uint8Array;
}

/** What one cursor value shows. */
export interface CursorPreview {
  /** The markdown of the hover; HTML images, so it needs `supportHtml`. */
  markdown: string;
  /** The image shrunk to a line of code, as a `data:` URI, for the small preview before the value; none for an `.ani`. */
  inline?: string;
}

/**
 * The preview of one image: it at its real size with the hotspot marked, the fallback keyword drawn beside it, and a
 * line that says the size and the hotspot. The hotspot is the one the CSS gives, else the file's own, else 0 0.
 *
 * @example
 * cursorPreview({ label: "url(a.cur) 2 3", image, hotspot: { x: 2, y: 3 }, fallback: "pointer" }); // { markdown, inline }
 */
export function cursorPreview({
  label,
  image,
  hotspot,
  fallback
}: {
  label: string;
  image: CursorImage;
  hotspot?:
    | {
        x: number;
        y: number;
      }
    | undefined;
  fallback?: string | undefined;
}) {
  const info = cursorImageInfo(image);
  if (!info) {
    return { markdown: `**cursor: ${label}**, not a readable ${image.kind} image` } satisfies CursorPreview;
  }

  const mime = mimeOf(info.kind);
  const href =
    mime === undefined
      ? undefined
      : bytesDataUri({
          mime,
          bytes: image.bytes
        });
  const point = hotspot ??
    ("hotspot" in info ? info.hotspot : undefined) ?? {
      x: 0,
      y: 0
    };
  const svg = hotspotSvg({
    href,
    width: info.width,
    height: info.height,
    hotspot: point
  });
  const drawn =
    fallback === undefined
      ? undefined
      : keywordSvg({
          keyword: fallback,
          size: FALLBACK_SIZE
        });
  const outerWidth = info.width + 8;
  const outerHeight = info.height + 8;
  const pictures = [`<img src="${svgDataUri(svg)}" width="${outerWidth}" height="${outerHeight}" alt="cursor">`];
  if (drawn !== undefined) {
    pictures.push(
      `<img src="${svgDataUri(drawn)}" width="${FALLBACK_SIZE}" height="${FALLBACK_SIZE}" alt="${fallback}">`
    );
  }

  const notes = [
    `${info.width} x ${info.height} px`,
    `hotspot ${point.x} ${point.y}`,
    ...(fallback === undefined ? [] : [`falls back to \`${fallback}\``]),
    ...(href === undefined ? ["animated: shown without its frames"] : [])
  ];
  return {
    markdown: `${pictures.join("&nbsp;&nbsp;&nbsp;")}\n\n**cursor: ${label}**\n\n${notes.join(", ")}`,
    ...(href === undefined
      ? {}
      : {
          inline: svgDataUri(
            inlineSvg({
              href,
              width: info.width,
              height: info.height
            })
          )
        })
  } satisfies CursorPreview;
}
