// What the text at an offset is, in a Svelte component, a stylesheet or a script. A component's `<style>` and
// `<script>` blocks are read as the language they are written in, so one call serves every language of a file
import type { SymbolContext } from "#entrypoint/registrations/symbol-docs.ts";

import { SymbolKind } from "./kinds.ts";

type Found = Omit<SymbolContext, "parent" | "owner"> & Partial<Pick<SymbolContext, "parent" | "owner">>;

const NAME = /[\w-]/u;
const IDENTIFIER = /[\p{L}\p{N}_$]/u;
const DIRECTIVE_NAME = /[\w:|-]/u;
const NOT_VALUE_END = /[^\s"']/u;
const STYLE_BLOCK = /<style\b[^>]*>(?<body>[\s\S]*?)<\/style>/giu;
const SCRIPT_BLOCK = /<script\b[^>]*>(?<body>[\s\S]*?)<\/script>/giu;
const STYLE_FILE = /\.(?:css|pcss|scss|less)$/iu;
const SCRIPT_FILE = /\.(?:[cm]?[jt]s|[jt]sx)$/iu;
const SNIPPET_HEAD = /\{(?:#snippet|@render)\s+$/u;
const MEMBER_OBJECT = /(?<object>[\p{L}\p{N}_$]+)\??\.$/u;
const KEY_COLON = /^[ \t]*:/u;
const CALLEE = /(?<callee>[\p{L}\p{N}_$]+)\s*\(\s*\{[^}]*$/u;
const TAG_NAME = /^<(?<name>[\w.:-]+)/u;
const VALUE_OPEN = /(?<attribute>[\w:|.-]+)\s*=\s*(?<open>"[^"]*|'[^']*|\{[^}]*)$/u;
const STATEMENT_END = [";", "}"];
const STATEMENT_START = [";", "{", "}"];
const QUOTES = new Set(["'", '"', "`"]);
const CUSTOM_PREFIX = "--";

function growWhile({ text, offset, accepts }: { text: string; offset: number; accepts: RegExp }) {
  let start = offset;
  while (start > 0 && accepts.test(text.charAt(start - 1))) {
    start--;
  }

  let end = offset;
  while (end < text.length && accepts.test(text.charAt(end))) {
    end++;
  }

  return start === end
    ? null
    : {
        start,
        end,
        text: text.slice(start, end)
      };
}

function blockAt({ text, pattern, offset }: { text: string; pattern: RegExp; offset: number }) {
  for (const match of text.matchAll(pattern)) {
    const body = match.groups?.["body"] ?? "";
    const start = match.index + match[0].indexOf(body, match[0].indexOf(">"));
    const isInside = start <= offset && offset <= start + body.length;
    if (isInside) {
      return {
        start,
        text: body
      };
    }
  }

  return null;
}

function cssSymbol({ text, offset }: { text: string; offset: number }) {
  const statementStart = Math.max(...STATEMENT_START.map(mark => text.lastIndexOf(mark, offset - 1))) + 1;
  const ends = [...STATEMENT_END, "{"].map(mark => text.indexOf(mark, offset)).filter(index => index !== -1);
  const statementEnd = ends.length === 0 ? text.length : Math.min(...ends);
  const isDeclaration = statementEnd >= text.length || text.charAt(statementEnd) !== "{";
  const colon = text.indexOf(":", statementStart);
  const isInStatement = isDeclaration && colon !== -1 && colon < statementEnd;
  if (!isInStatement) {
    return null;
  }

  const head = text.slice(statementStart, colon);
  const property = head.trim();
  const word = growWhile({
    text,
    offset,
    accepts: NAME
  });
  if (property === "" || word === null) {
    return null;
  }

  if (offset <= colon) {
    const start = statementStart + head.indexOf(property);
    return {
      kind: property.startsWith(CUSTOM_PREFIX) ? SymbolKind.CSS_CUSTOM_PROPERTY : SymbolKind.CSS_PROPERTY,
      name: property,
      start,
      end: start + property.length
    };
  }

  return {
    kind: word.text.startsWith(CUSTOM_PREFIX) ? SymbolKind.CSS_CUSTOM_PROPERTY : SymbolKind.CSS_VALUE,
    name: word.text,
    parent: property,
    start: word.start,
    end: word.end
  };
}

function scriptSymbol({ text, offset }: { text: string; offset: number }) {
  const word = growWhile({
    text,
    offset,
    accepts: IDENTIFIER
  });
  if (word === null) {
    return null;
  }

  const lineStart = text.lastIndexOf("\n", word.start - 1) + 1;
  const before = text.slice(lineStart, word.start);
  const range = {
    name: word.text,
    start: word.start,
    end: word.end
  };
  const quoteCount = [...before].filter(character => QUOTES.has(character)).length;
  if (quoteCount % 2 === 1) {
    return {
      kind: SymbolKind.SCRIPT_STRING,
      ...range
    };
  }

  const object = MEMBER_OBJECT.exec(before)?.groups?.["object"];
  if (object !== undefined) {
    return {
      kind: SymbolKind.SCRIPT_MEMBER,
      parent: object,
      ...range
    };
  }

  if (KEY_COLON.test(text.slice(word.end))) {
    const callee = CALLEE.exec(text.slice(0, word.start))?.groups?.["callee"];
    return {
      kind: SymbolKind.SCRIPT_PROPERTY,
      ...(callee === undefined ? {} : { parent: callee }),
      ...range
    };
  }

  return {
    kind: SymbolKind.SCRIPT_IDENTIFIER,
    ...range
  };
}

interface TagScan {
  tagStart: number;
  depth: number;
  quote: string;
}

function isTagOpen({ text, index }: { text: string; index: number }) {
  return text.charAt(index) === "<" && /[A-Za-z]/u.test(text.charAt(index + 1));
}

// Moves the scan past one character of a start tag: its quotes and `{...}` expressions hide a `>`
function scanInsideTag({ scan, character }: { scan: TagScan; character: string }) {
  const isQuote = scan.depth === 0 && (character === '"' || character === "'");
  const isOutsideQuote = scan.quote === "";
  if (isQuote && isOutsideQuote) {
    scan.quote = character;
  } else if (isQuote && scan.quote === character) {
    scan.quote = "";
  } else if (isOutsideQuote && character === "{") {
    scan.depth++;
  } else if (isOutsideQuote && character === "}" && scan.depth > 0) {
    scan.depth--;
  } else if (isOutsideQuote && scan.depth === 0 && character === ">") {
    scan.tagStart = -1;
  }
}

/** The start tag the offset is inside: where it opens and its name; null outside any. */
function startTagAt({ text, offset }: { text: string; offset: number }) {
  const scan: TagScan = {
    tagStart: -1,
    depth: 0,
    quote: ""
  };
  for (let index = 0; index < offset; index++) {
    if (scan.tagStart !== -1) {
      scanInsideTag({
        scan,
        character: text.charAt(index)
      });
      continue;
    }

    scan.tagStart = isTagOpen({
      text,
      index
    })
      ? index
      : -1;
    scan.depth = 0;
    scan.quote = "";
  }

  const name = scan.tagStart === -1 ? undefined : TAG_NAME.exec(text.slice(scan.tagStart))?.groups?.["name"];
  return name === undefined
    ? null
    : {
        name,
        start: scan.tagStart
      };
}

function markupSymbol({ text, offset }: { text: string; offset: number }) {
  const snippetWord = growWhile({
    text,
    offset,
    accepts: IDENTIFIER
  });
  if (snippetWord !== null && SNIPPET_HEAD.test(text.slice(0, snippetWord.start))) {
    return {
      kind: SymbolKind.MARKUP_SNIPPET,
      name: snippetWord.text,
      start: snippetWord.start,
      end: snippetWord.end
    };
  }

  const tag = startTagAt({
    text,
    offset
  });
  if (tag === null) {
    return null;
  }

  const nameEnd = tag.start + 1 + tag.name.length;
  if (offset <= nameEnd) {
    return {
      kind: SymbolKind.MARKUP_TAG,
      name: tag.name,
      start: tag.start + 1,
      end: nameEnd
    };
  }

  const open = VALUE_OPEN.exec(text.slice(nameEnd, offset))?.groups;
  if (open === undefined) {
    const word = growWhile({
      text,
      offset,
      accepts: DIRECTIVE_NAME
    });
    return word === null
      ? null
      : {
          kind: word.text.includes(":") ? SymbolKind.MARKUP_DIRECTIVE : SymbolKind.MARKUP_ATTRIBUTE,
          name: word.text,
          owner: tag.name,
          start: word.start,
          end: word.end
        };
  }

  if (open["open"]?.startsWith("{")) {
    const inner = scriptSymbol({
      text,
      offset
    });
    return inner === null
      ? null
      : {
          ...inner,
          owner: tag.name
        };
  }

  const word = growWhile({
    text,
    offset,
    accepts: NOT_VALUE_END
  });
  return word === null
    ? null
    : {
        kind: SymbolKind.MARKUP_ATTRIBUTE_VALUE,
        name: word.text,
        parent: open["attribute"] ?? "",
        owner: tag.name,
        start: word.start,
        end: word.end
      };
}

function shifted({ symbol, by }: { symbol: Found | null; by: number }) {
  return symbol === null
    ? null
    : {
        ...symbol,
        start: symbol.start + by,
        end: symbol.end + by
      };
}

/**
 * What the text at an offset is, in a Svelte component, a stylesheet or a script: a CSS property or one of its values,
 * a custom property, a tag, an attribute and its value, a directive, a snippet, or a script identifier, member, option
 * key or string.
 *
 * @example
 * symbolAt({ text: "<style>a { -x-y: 1px }</style>", path: "a.svelte", offset: 12 }); // { kind: "css-property", ... }
 */
function locate({ text, path, offset }: { text: string; path?: string | undefined; offset: number }) {
  if (path !== undefined && STYLE_FILE.test(path)) {
    return cssSymbol({
      text,
      offset
    });
  }

  if (path !== undefined && SCRIPT_FILE.test(path)) {
    return scriptSymbol({
      text,
      offset
    });
  }

  for (const [pattern, read] of [
    [STYLE_BLOCK, cssSymbol],
    [SCRIPT_BLOCK, scriptSymbol]
  ] as const) {
    const block = blockAt({
      text,
      pattern,
      offset
    });
    if (block !== null) {
      return shifted({
        symbol: read({
          text: block.text,
          offset: offset - block.start
        }),
        by: block.start
      });
    }
  }

  return markupSymbol({
    text,
    offset
  });
}

/**
 * What the text at an offset is, as a `SymbolContext`; null where nothing is documentable.
 *
 * @example
 * symbolAt({ text: "a { -x-y: 1px }", path: "a.css", offset: 5 }); // { kind: "css-property", name: "-x-y", ... }
 */
export function symbolAt(where: { text: string; path?: string | undefined; offset: number }) {
  const found: SymbolContext | null = locate(where);
  return found;
}
