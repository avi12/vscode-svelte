import { MarkdownString } from "vscode";

import { sizedImages } from "./image-size.ts";

/**
 * The markdown of a hover or a completion's documentation, with its images written as `<img>` that carry a width and
 * a height, so VS Code lays the popup out before an image has loaded.
 *
 * @example
 * const hover = new Hover(previewMarkdown(`![swatch](data:image/png;base64,${png})\n\nA colour.`));
 * // the image is an <img> of its own size, narrowed to 320 wide
 */
export function previewMarkdown(markdown: string) {
  const rendered = new MarkdownString(sizedImages(markdown));
  rendered.supportHtml = true;
  return rendered;
}
