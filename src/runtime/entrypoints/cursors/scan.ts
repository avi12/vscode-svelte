// Finds the `cursor` declarations of a text: in a stylesheet, a `<style>` block and a `style=` attribute alike. Plain
// text work, so it holds for every language a selector matches

/** One value of a `cursor` declaration: an image with its hotspot, or a keyword. */
export interface CursorItem {
  /** The text of the `url(...)` or of the keyword. */
  text: string;
  /** Offset of the item's first character. */
  start: number;
  /** Offset after the item's last character. */
  end: number;
  /** The path or `data:` URI inside `url()`, when the item is one. */
  url?: string;
  /** The hotspot written after the `url()`, when there is one. */
  hotspot?: {
    x: number;
    y: number;
  };
  /** The keyword, when the item is one. */
  keyword?: string;
}

/** One `cursor: ...` declaration. */
export interface CursorDeclaration {
  items: CursorItem[];
  /** The keyword the browser falls back to: the last item, when it is not an image. */
  fallback?: string;
}

const DECLARATION = /(?<![\w-])cursor\s*:\s*(?<value>[^;{}\n<>]*)/giu;
const ITEM =
  /\s*(?:url\(\s*(?:"(?<double>[^"]*)"|'(?<single>[^']*)'|(?<bare>[^)'"\s]*))\s*\)(?:\s+(?<x>-?\d+(?:\.\d+)?)\s+(?<y>-?\d+(?:\.\d+)?))?|(?<word>[a-z-]+))\s*(?:,|$)/iuy;

function itemsOf({ value, base }: { value: string; base: number }) {
  const items: CursorItem[] = [];
  ITEM.lastIndex = 0;
  for (;;) {
    const found = ITEM.exec(value);
    if (!found?.groups) {
      return items;
    }

    const { double, single, bare, x, y, word } = found.groups;
    const lead = found[0].length - found[0].trimStart().length;
    const start = base + found.index + lead;
    const text = found[0].trim().replace(/\s*,$/u, "");
    const item: CursorItem = {
      text,
      start,
      end: start + text.length
    };
    const url = double ?? single ?? bare;
    if (url !== undefined) {
      item.url = url;
    }

    if (x !== undefined && y !== undefined) {
      item.hotspot = {
        x: Number(x),
        y: Number(y)
      };
    }

    if (word !== undefined) {
      item.keyword = word.toLowerCase();
    }

    items.push(item);
    const isDone = found[0].length === 0 || ITEM.lastIndex >= value.length;
    if (isDone) {
      return items;
    }
  }
}

/**
 * Every `cursor` declaration of `text`, each with its values in order.
 *
 * @example
 * cursorDeclarations("a { cursor: url(a.cur) 2 3, pointer }")[0]?.fallback; // "pointer"
 */
export function cursorDeclarations(text: string) {
  const found: CursorDeclaration[] = [];
  for (const match of text.matchAll(DECLARATION)) {
    const raw = match.groups?.["value"] ?? "";
    // A `style="..."` attribute leaves its closing quote after the value
    const value = raw.replace(/\s*["']\s*$/u, "").replace(/\s*!important\s*$/iu, "");
    const base = match.index + match[0].length - raw.length;
    const items = itemsOf({
      value,
      base
    });
    if (items.length === 0) {
      continue;
    }

    const last = items.at(-1);
    found.push({
      items,
      ...(last?.keyword === undefined ? {} : { fallback: last.keyword })
    });
  }

  return found;
}
