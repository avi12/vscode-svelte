import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createSymbolDocs } from "./docs.ts";
import { SymbolKind } from "./locate.generated.ts";
import { mergePages, novelty } from "./merge.ts";

const MDN = "[MDN Reference](https://developer.mozilla.org/docs/Web/CSS/display)";
const BUILTIN = `Defines the display type of an element.\n\n${MDN}`;

describe("one page from several", () => {
  it("says each sentence once and each link once, links in one row", () => {
    const ours = `**\`display\`**\n\nDefines the display type of an element.\n\n[MDN](https://developer.mozilla.org/docs/Web/CSS/display/) | [Spec](https://drafts.csswg.org/css-display/)`;
    const merged = mergePages([BUILTIN, ours]);
    assert.equal(merged.split("Defines the display type").length, 2);
    assert.equal(merged.match(/developer\.mozilla\.org/gu)?.length, 1);
    assert.match(merged, /\[MDN Reference\]\(.*\) \| \[Spec\]\(/u);
  });

  it("adds nothing when the other page already says it all", () => {
    assert.equal(
      novelty({
        known: [BUILTIN],
        page: BUILTIN
      }),
      ""
    );
  });

  it("keeps a sentence the other page lacks, and only the new link", () => {
    const page = `Block-level box.\n\n${MDN} | [Spec](https://drafts.csswg.org/css-display/)`;
    assert.equal(
      novelty({
        known: [BUILTIN],
        page
      }),
      "Block-level box.\n\n[Spec](https://drafts.csswg.org/css-display/)"
    );
  });

  it("does not take a short title as the sentence it appears in", () => {
    assert.match(mergePages(["The color of the text, as the page sets it.", "**`color`**"]), /`color`/u);
  });
});

describe("a value with no description of its own", () => {
  it("writes no filler sentence", () => {
    const engine = createSymbolDocs({
      symbols: [
        {
          kind: SymbolKind.CSS_PROPERTY,
          name: "float",
          description: "Places an element at a side of its container.",
          values: [{ name: "left" }]
        }
      ]
    });
    const markdown =
      engine.markdownFor({
        kind: SymbolKind.CSS_VALUE,
        name: "left",
        parent: "float"
      }) ?? "";
    assert.doesNotMatch(markdown, /A value of|A keyword value of/u);
  });
});
