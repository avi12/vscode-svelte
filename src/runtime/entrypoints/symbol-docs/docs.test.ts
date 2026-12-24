import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createSymbolDocs } from "./docs.ts";
import { SymbolKind } from "./locate.generated.ts";

const CURSOR = "https://developer.mozilla.org/docs/Web/CSS/cursor";
const VENDOR = "https://learn.example/shape";

describe("the footer of a symbol's docs", () => {
  const docs = createSymbolDocs({
    resolvers: [
      ({ kind, name, parent }) => {
        const isCursorValue = kind === SymbolKind.CSS_VALUE && parent === "cursor";
        return isCursorValue
          ? {
              kind,
              name,
              parent,
              description: "Both names.",
              url: VENDOR,
              label: "WinUI: Shape"
            }
          : undefined;
      }
    ]
  });

  it("puts the MDN page and the vendor page in one row, each URL once", () => {
    const { markdown } = docs.hover({
      text: ".a { cursor: move }",
      path: "a.css",
      offset: 15
    }) ?? { markdown: "" };
    assert.ok(markdown.endsWith(`[MDN: cursor](${CURSOR}) | [WinUI: Shape](${VENDOR})`), markdown);
  });

  it("gives a plugin-only property no MDN link", () => {
    const doc = {
      kind: SymbolKind.CSS_PROPERTY,
      name: "-x-y",
      description: "d",
      url: VENDOR
    };
    assert.ok(docs.markdownOfDoc(doc).endsWith(`[Documentation](${VENDOR})`));
  });
});

describe("the docs of a prop by its declared type", () => {
  const docs = createSymbolDocs({
    propType: ({ name }) => (name === "glyph" ? "GlyphInput" : undefined),
    typeResolvers: [
      ({ typeName, context }) => ({
        kind: SymbolKind.MARKUP_ATTRIBUTE,
        name: context.name,
        description: `A ${typeName}.`
      })
    ]
  });

  it("documents an attribute whose prop has a declared type", () => {
    const text = "<Card glyph={x} other={y} />";
    const found = docs.hover({
      text,
      path: "a.svelte",
      offset: text.indexOf("glyph") + 1
    });
    assert.match(found?.markdown ?? "", /A GlyphInput\./u);
    assert.equal(
      docs.hover({
        text,
        path: "a.svelte",
        offset: text.indexOf("other") + 1
      }),
      null
    );
  });
});

describe("listing the values of a property", () => {
  const docs = createSymbolDocs({
    symbols: [
      {
        kind: SymbolKind.CSS_PROPERTY,
        name: "-x-mode",
        description: "A mode.",
        values: [
          {
            name: "fast",
            description: "Quickly.",
            url: VENDOR
          },
          { name: "slow" }
        ]
      }
    ]
  });

  it("lists each declared value with its own doc", () => {
    const rows = docs.list({
      kind: SymbolKind.CSS_VALUE,
      parent: "-x-mode"
    });
    assert.deepEqual(
      rows.map(({ name, parent, description }) => [name, parent, description]),
      [
        ["fast", "-x-mode", "Quickly."],
        ["slow", "-x-mode", ""]
      ]
    );
  });

  it("lists nothing for a property that declares none", () => {
    assert.deepEqual(
      docs.list({
        kind: SymbolKind.CSS_VALUE,
        parent: "color"
      }),
      []
    );
  });
});

describe("the functions and units of a value", () => {
  const text = ".a { width: brand(1px); color: -x-paint(2cqi) }";
  function markdownAt({ docs, word }: { docs: ReturnType<typeof createSymbolDocs>; word: string }) {
    return (
      docs.hover({
        text,
        path: "a.css",
        offset: text.indexOf(word) + 1
      })?.markdown ?? ""
    );
  }

  it("are documented as what they are", () => {
    const docs = createSymbolDocs({
      symbols: [
        {
          kind: SymbolKind.CSS_FUNCTION,
          name: "brand()",
          description: "A brand size."
        },
        {
          kind: SymbolKind.CSS_UNIT,
          name: "cqi",
          description: "A part of the container."
        }
      ]
    });
    assert.match(
      markdownAt({
        docs,
        word: "brand"
      }),
      /A brand size\./u
    );
    assert.match(
      markdownAt({
        docs,
        word: "2cqi"
      }),
      /A part of the container\./u
    );
  });

  it("are also values of their property, under the text they are written with", () => {
    const docs = createSymbolDocs({
      symbols: [
        {
          kind: SymbolKind.CSS_VALUE,
          name: "1px",
          description: "A hair."
        },
        {
          kind: SymbolKind.CSS_PROPERTY,
          name: "color",
          description: "The color.",
          values: [
            {
              name: "-x-paint",
              description: "A paint."
            }
          ]
        }
      ],
      resolvers: [
        ({ kind, name }) => {
          const isBrand = kind === SymbolKind.CSS_VALUE && name === "brand";
          return isBrand
            ? {
                kind,
                name,
                description: "From a resolver."
              }
            : undefined;
        }
      ]
    });
    assert.match(
      markdownAt({
        docs,
        word: "brand"
      }),
      /From a resolver\./u
    );
    assert.match(
      markdownAt({
        docs,
        word: "1px"
      }),
      /A hair\./u
    );
    const paint = markdownAt({
      docs,
      word: "-x-paint"
    });
    assert.match(paint, /A paint\./u);
    assert.match(paint, /The color\./u);
  });
});
