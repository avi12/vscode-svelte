import { isInStyle } from "#runtime/shared/css-values/context.generated.ts";
import { valuePicture } from "#runtime/shared/css-values/picture.generated.ts";

export { valuePicture } from "#runtime/shared/css-values/picture.generated.ts";

const DECLARATION = /(?<property>[a-z-]+)\s*:\s*(?<value>(?:[^;{}"']|"[^"]*"|'[^']*')+)/giu;

/** A declaration of a stylesheet, a `<style>` block or a `style=` attribute that has a picture. */
export interface CssValuePicture {
  property: string;
  /** Offset of the first character of the value. */
  start: number;
  /** Offset after the last character of the value. */
  end: number;
  svg: string;
}

/**
 * The pictures of every value in the file that has one: gradients, shadows, transforms, filters, clip paths, easings
 * and font samples, in a stylesheet (`.css`, `.scss`, `.less`), a `<style>` block or a `style=` attribute.
 *
 * @example
 * cssValuePictures({ text: "a { background: linear-gradient(red, blue) }", path: "a.css", scale: 3 });
 * // [{ property: "background", start: 16, end: 42, svg: "<svg ...>" }]
 * @param options - The whole file `text`, its `path` and the `scale` of each drawing (1 is 64 by 40).
 * @returns One picture per value that has something to draw, in text order.
 */
export function cssValuePictures({ text, path, scale }: { text: string; path: string; scale?: number | undefined }) {
  return [...text.matchAll(DECLARATION)].flatMap(match => {
    const { property = "", value = "" } = match.groups ?? {};
    const start = match.index + match[0].length - value.length;
    const svg = isInStyle({
      before: text.slice(0, start),
      path
    })
      ? valuePicture({
          property,
          value: value.trim(),
          ...(scale === undefined ? {} : { scale })
        })
      : undefined;
    return svg === undefined
      ? []
      : [
          {
            property: property.toLowerCase(),
            start,
            end: start + value.trimEnd().length,
            svg
          } satisfies CssValuePicture
        ];
  });
}

export { keywordPicture } from "#runtime/shared/css-drawings/keyword.ts";
