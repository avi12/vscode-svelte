// Where the declarations of a file are: the one scanner of CSS text here. It takes each comment, string, `url()` and
// SCSS interpolation as one piece, and a semicolon or a colon inside parentheses as part of the value
import { isInStyle } from "#runtime/shared/css-values/context.generated.ts";

/** A declaration and where its value is, in the text of the file. */
export interface Declaration {
  /** In lower case, except for a custom property, whose name has its case. */
  property: string;
  /** The value, with a space for each character of a comment. */
  value: string;
  start: number;
  end: number;
}

/** What a character of CSS says nothing about on its own: a comment, a string, a bare `url()`, an escape, `#{}`. */
const PIECE =
  /\/\*[^]*?(?:\*\/|$)|(?<!:)\/\/.*|"(?:[^"\\\n]|\\[^])*"?|'(?:[^'\\\n]|\\[^])*'?|\burl\(\s*(?!["'\s])(?:[^)\\]|\\[^])*\)?|\\[^]|#\{[^}]*\}/giu;
const COMMENT = /^\/[*/]/u;
const STRUCTURE = /[;:(){}]/gu;
const PROPERTY = /^(?:--[^\s]+|-?[a-z][a-z-]*)$/iu;
/** The style of a markup file: what a `<style>` holds, and the value of each `style` attribute. */
const MARKUP_STYLE =
  /<style\b[^>]*>(?<block>[^]*?)(?:<\/style>|$)|\bstyle\s*=\s*(?:"(?<double>[^"]*)"|'(?<single>[^']*)')/dgiu;

/** Replaces each piece that `isHidden` picks by as many of `filler`, so every offset stays. */
function hide({ css, filler, isHidden }: { css: string; filler: string; isHidden(piece: string): boolean }) {
  return css.replaceAll(PIECE, piece => (isHidden(piece) ? filler.repeat(piece.length) : piece));
}

/** The declarations of `css`, a stylesheet or what a `style` attribute holds. */
function scan(css: string) {
  const text = hide({
    css,
    filler: " ",
    isHidden: piece => COMMENT.test(piece)
  });
  // Without any piece, a mark of `STRUCTURE` is always one
  const shape = hide({
    css: text,
    filler: "_",
    isHidden: () => true
  });
  const found: Declaration[] = [];
  let itemStart = 0;
  let colon: number | undefined;
  let depth = 0;

  function endItem({ at, isDeclaration }: { at: number; isDeclaration: boolean }) {
    const property = text.slice(itemStart, colon ?? itemStart).trim();
    const written = colon === undefined ? "" : text.slice(colon + 1, at);
    const value = written.trim();
    const hasValue = isDeclaration && value !== "" && PROPERTY.test(property);
    if (hasValue) {
      const start = at - written.trimStart().length;
      found.push({
        property: property.startsWith("--") ? property : property.toLowerCase(),
        value,
        start,
        end: start + value.length
      });
    }

    itemStart = at + 1;
    colon = undefined;
    depth = 0;
  }

  for (const { 0: mark, index } of shape.matchAll(STRUCTURE)) {
    if (mark === "(") {
      depth += 1;
    } else if (mark === ")") {
      depth = Math.max(0, depth - 1);
    } else if (mark === "{" || mark === "}" || (mark === ";" && depth === 0)) {
      // A brace ends what is open too, so a parenthesis still to be closed costs one declaration, not the file
      endItem({
        at: index,
        isDeclaration: mark !== "{"
      });
    } else if (mark === ":" && depth === 0) {
      colon ??= index;
    }
  }
  endItem({
    at: css.length,
    isDeclaration: true
  });
  return found;
}

/** The parts of a file that are CSS, and where each starts. */
function styleParts({ text, path }: { text: string; path: string }) {
  const isStylesheet = isInStyle({
    before: "",
    path
  });
  if (isStylesheet) {
    return [
      {
        css: text,
        offset: 0
      }
    ];
  }

  return [...text.matchAll(MARKUP_STYLE)].flatMap(({ groups, indices }) => {
    const [name] = ["block", "double", "single"].filter(each => groups?.[each] !== undefined);
    const [offset] = (name !== undefined && indices?.groups?.[name]) || [];
    return name === undefined || offset === undefined
      ? []
      : [
          {
            css: groups?.[name] ?? "",
            offset
          }
        ];
  });
}

/** Every declaration of a stylesheet, of the `<style>` blocks or of the `style` attributes of a file, in text order. */
export function declarationsOf(file: { text: string; path: string }) {
  return styleParts(file).flatMap(({ css, offset }) =>
    scan(css).map(({ start, end, ...declaration }) => ({
      ...declaration,
      start: start + offset,
      end: end + offset
    }))
  );
}
