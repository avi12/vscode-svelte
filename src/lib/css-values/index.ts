import { cssDeclarations } from "#runtime/shared/css-values/syntax/declarations.generated.ts";

import { anyPicture } from "./any-picture.ts";

export { valuePicture } from "#runtime/shared/css-values/picture.generated.ts";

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
 * and font samples, in a stylesheet (`.css`, `.scss`, `.less`), a `<style>` block or a `style=` attribute. A custom
 * property draws the gradient, shadow or easing it holds, and an `if()` its first branch that has a picture.
 *
 * @example
 * cssValuePictures({ text: "a { background: linear-gradient(red, blue) }", path: "a.css", scale: 3 });
 * // [{ property: "background", start: 16, end: 42, svg: "<svg ...>" }]
 * @param options - The whole file `text`, its `path` and the `scale` of each drawing (1 is 64 by 40).
 * @returns One picture per value that has something to draw, in text order.
 */
export function cssValuePictures({ text, path, scale }: { text: string; path: string; scale?: number | undefined }) {
  const declarations = cssDeclarations({
    text,
    path
  });
  return declarations.flatMap(({ property, valueStart: start, valueEnd: end }) => {
    const svg = anyPicture({
      property,
      value: text.slice(start, end),
      scale
    });
    return svg === undefined
      ? []
      : [
          {
            property,
            start,
            end,
            svg
          } satisfies CssValuePicture
        ];
  });
}

export { keywordPicture } from "#runtime/shared/css-drawings/keyword.ts";
