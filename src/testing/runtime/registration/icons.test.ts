import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { describe, it } from "node:test";

import type * as icons from "#runtime/shared/icons/icon.ts";

const load = createRequire(import.meta.url);
const { codiconOf, iconKindOf, iconText, iconUri, iconThemeIcon, isIcon, textSvg, IconKind }: typeof icons = load(
  "#runtime/shared/icons/icon.ts"
);

class ThemeIcon {
  id: string;
  color: unknown;
  constructor(id: string, color?: unknown) {
    this.id = id;
    this.color = color;
  }
}

const vscode = JSON.parse("{}");
Object.assign(vscode, {
  ThemeIcon,
  ThemeColor: class {
    id: string;
    constructor(id: string) {
      this.id = id;
    }
  },
  Uri: {
    parse: (value: string) => ({ value }),
    file: (path: string) => ({ value: `file://${path}` }),
    joinPath: (base: { value: string }, path: string) => ({ value: `${base.value}/${path}` })
  }
});
const extensionUri = JSON.parse('{ "value": "ext" }');

describe("icon model", () => {
  it("reads codicons", () => {
    assert.equal(codiconOf("$(bug)"), "bug");
    assert.equal(codiconOf("$(sync~spin)"), "sync~spin");
    assert.equal(codiconOf("media/a.svg"), undefined);
    assert.equal(codiconOf({ codicon: "check" }), "check");
  });

  it("names each kind", () => {
    assert.equal(iconKindOf("$(bug)"), IconKind.CODICON);
    assert.equal(iconKindOf("a.png"), IconKind.PATH);
    assert.equal(iconKindOf({ svg: "<svg/>" }), IconKind.SVG);
    assert.equal(iconKindOf({ text: "A" }), IconKind.TEXT);
    assert.equal(
      iconKindOf({
        glyph: {
          fontFamily: "x",
          codePoint: 65
        }
      }),
      IconKind.GLYPH
    );
  });

  it("makes a Uri of every image and none of a codicon", () => {
    assert.equal(
      iconUri({
        vscode,
        icon: "$(bug)",
        extensionUri
      }),
      undefined
    );
    assert.deepEqual(
      iconUri({
        vscode,
        icon: "media/a.png",
        extensionUri
      }),
      { value: "ext/media/a.png" }
    );
    assert.deepEqual(
      iconUri({
        vscode,
        icon: {
          png: "/abs/a.png"
        },
        extensionUri
      }),
      { value: "file:///abs/a.png" }
    );
    assert.deepEqual(
      iconUri({
        vscode,
        icon: {
          dataUri: "data:x"
        },
        extensionUri
      }),
      { value: "data:x" }
    );
    assert.match(
      JSON.stringify(
        iconUri({
          vscode,
          icon: {
            text: "<A>"
          },
          extensionUri
        })
      ),
      /data:image\/svg\+xml/u
    );
  });

  it("escapes text inside the svg", () => {
    assert.match(textSvg({ text: "<&>" }), /&lt;&amp;&gt;/u);
  });

  it("makes a ThemeIcon and label text", () => {
    const made = iconThemeIcon({
      vscode,
      icon: {
        codicon: "bug",
        color: "charts.red"
      }
    });
    assert.equal(made?.id, "bug");
    assert.equal(
      iconThemeIcon({
        vscode,
        icon: {
          svg: ""
        }
      }),
      undefined
    );
    assert.equal(iconText("$(bug)"), "$(bug)");
    assert.equal(iconText({ text: "A" }), "A");
    assert.equal(iconText({ png: "a.png" }), "");
  });

  it("guards what an extension hands over", () => {
    assert.equal(isIcon("$(bug)"), true);
    assert.equal(isIcon({ svg: 1 }), false);
    assert.equal(
      isIcon({
        glyph: {
          fontFamily: "f",
          codePoint: 1
        }
      }),
      true
    );
  });
});
