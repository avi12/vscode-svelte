const STYLE_ATTRIBUTE = /\bstyle\s*=\s*(["'])(?:(?!\1)[^])*$/iu;
const STYLE_OPEN = /<style\b[^>]*>/giu;
const STYLE_CLOSE = "</style>";
const STYLESHEET = /\.(?:css|pcss|scss|sass|less)$/iu;

/**
 * Whether the text before a position is in style: a stylesheet file, a `<style>` block that is still open, or a
 * `style=` attribute.
 *
 * @example
 * isInStyle({ before: "<style>a { ", path: "a.svelte" }); // true
 * @param options - The text `before` the position and the file's `path`.
 * @returns True inside style.
 */
export function isInStyle({ before, path }: { before: string; path: string }) {
  if (STYLESHEET.test(path)) {
    return true;
  }

  const lastOpen = [...before.matchAll(STYLE_OPEN)].at(-1);
  const isInBlock = lastOpen !== undefined && before.indexOf(STYLE_CLOSE, lastOpen.index) === -1;
  return isInBlock || STYLE_ATTRIBUTE.test(before);
}
