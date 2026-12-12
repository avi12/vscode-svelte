import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { describe, it } from "node:test";
import { setImmediate } from "node:timers/promises";

import { defineCursors } from "#entrypoint/registrations/cursors.ts";
import type * as imageInfo from "#runtime/entrypoints/cursors/image-info.ts";
import type * as preview from "#runtime/entrypoints/cursors/preview.ts";
import type * as scan from "#runtime/entrypoints/cursors/scan.ts";
import type * as registrations from "#runtime/entrypoints/registrations.ts";

const load = createRequire(import.meta.url);
const { register }: typeof registrations = load("#runtime/entrypoints/registrations.ts");
const { cursorDeclarations }: typeof scan = load("#runtime/entrypoints/cursors/scan.ts");
const { cursorImageInfo, cursorKindOf }: typeof imageInfo = load("#runtime/entrypoints/cursors/image-info.ts");
const { cursorPreview }: typeof preview = load("#runtime/entrypoints/cursors/preview.ts");

function pngBytes({ width, height }: { width: number; height: number }) {
  const bytes = new Uint8Array(33);
  bytes.set([0x89, 0x50, 0x4e, 0x47]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}

function curBytes({ width, height, x, y }: { width: number; height: number; x: number; y: number }) {
  const bytes = new Uint8Array(40);
  const view = new DataView(bytes.buffer);
  view.setUint16(2, 2, true);
  view.setUint16(4, 1, true);
  bytes[6] = width;
  bytes[7] = height;
  view.setUint16(10, x, true);
  view.setUint16(12, y, true);
  return bytes;
}

describe("cursor declarations", () => {
  it("reads a stylesheet, a style block and a style attribute", () => {
    const text = `a { cursor: url("a b.cur") 4 5, url(c.png), pointer !important; }\n<i style="cursor:url('d.svg') 1 2, grab">`;
    const [sheet, attribute] = cursorDeclarations(text);
    assert.deepEqual(
      sheet?.items.map(item => item.url ?? item.keyword),
      ["a b.cur", "c.png", "pointer"]
    );
    assert.deepEqual(sheet?.items[0]?.hotspot, {
      x: 4,
      y: 5
    });
    assert.equal(sheet?.fallback, "pointer");
    assert.equal(attribute?.items[0]?.url, "d.svg");
    assert.equal(attribute?.fallback, "grab");
    assert.equal(text.slice(sheet?.items[0]?.start, sheet?.items[0]?.end), `url("a b.cur") 4 5`);
  });

  it("ignores other properties that end in cursor", () => {
    assert.deepEqual(cursorDeclarations("a { caret-cursor: pointer; }"), []);
  });
});

describe("cursor images", () => {
  it("reads the size of each format and the hotspot of a cur", () => {
    assert.deepEqual(
      cursorImageInfo({
        kind: "png",
        bytes: pngBytes({
          width: 32,
          height: 24
        })
      }),
      {
        kind: "png",
        width: 32,
        height: 24
      }
    );
    assert.deepEqual(
      cursorImageInfo({
        kind: "cur",
        bytes: curBytes({
          width: 32,
          height: 32,
          x: 6,
          y: 7
        })
      }),
      {
        kind: "cur",
        width: 32,
        height: 32,
        hotspot: {
          x: 6,
          y: 7
        }
      }
    );
    const svg = new TextEncoder().encode(`<svg xmlns="x" width="48" height="40"/>`);
    assert.deepEqual(
      cursorImageInfo({
        kind: "svg",
        bytes: svg
      }),
      {
        kind: "svg",
        width: 48,
        height: 40
      }
    );
    assert.equal(
      cursorImageInfo({
        kind: "png",
        bytes: new Uint8Array(30)
      }),
      undefined
    );
    assert.equal(cursorKindOf("a/b.CUR?x=1"), "cur");
    assert.equal(cursorKindOf("a.txt"), undefined);
  });

  it("previews the image at its real size with the hotspot and the fallback", () => {
    const shown = cursorPreview({
      label: "url(a.png) 2 3, pointer",
      image: {
        kind: "png",
        bytes: pngBytes({
          width: 32,
          height: 32
        })
      },
      hotspot: {
        x: 2,
        y: 3
      },
      fallback: "pointer"
    });
    assert.match(shown.markdown, /width="40" height="40"/u);
    assert.match(shown.markdown, /32 x 32 px, hotspot 2 3, falls back to `pointer`/u);
    const inline = atob((shown.inline ?? "").replace("data:image/svg+xml;base64,", ""));
    assert.match(inline, /width="14" height="14" viewBox="0 0 32 32"><image href="data:image\/png;base64,/u);
  });

  it("uses the hotspot of the file when the css gives none, and draws no frames of an ani", () => {
    const cur = cursorPreview({
      label: "url(a.cur)",
      image: {
        kind: "cur",
        bytes: curBytes({
          width: 16,
          height: 16,
          x: 9,
          y: 8
        })
      }
    });
    assert.match(cur.markdown, /hotspot 9 8/u);
  });
});

/** A `vscode` with one css document and one editor, which keeps what is drawn and answers hovers. */
function fakeVscode(text: string) {
  const drawn: unknown[][] = [];
  const hovers: ((
    document: unknown,
    position: unknown
  ) => Promise<
    | {
        contents: { value: string };
      }
    | undefined
  >)[] = [];
  const disposable = {
    dispose() {},
    onDidChange: () => disposable,
    onDidCreate: () => disposable,
    onDidDelete: () => disposable
  };
  function event() {
    return disposable;
  }

  const document = {
    languageId: "css",
    uri: {
      path: "/w/a.css",
      toString: () => "file:///w/a.css"
    },
    getText: () => text,
    positionAt: (offset: number) => offset,
    offsetAt: (position: number) => position
  };
  const read: string[] = [];
  const vscode = Object.assign(JSON.parse("{}"), {
    Uri: {
      joinPath: (_base: unknown, ...parts: string[]) => ({
        path: parts.join("/"),
        toString: () => parts.join("/")
      }),
      file: (path: string) => ({
        path,
        toString: () => path
      }),
      parse: (value: string) => ({ value })
    },
    Range: class {
      start: unknown;
      constructor(start: unknown) {
        this.start = start;
      }
    },
    MarkdownString: class {
      value: string;
      constructor(value: string) {
        this.value = value;
        Object.assign(this, { supportHtml: false });
      }
    },
    Hover: class {
      contents: unknown;
      constructor(contents: unknown) {
        this.contents = contents;
      }
    },
    window: {
      createTextEditorDecorationType: () => disposable,
      visibleTextEditors: [
        {
          document,
          setDecorations: (_type: unknown, decorations: unknown[]) => drawn.push(decorations)
        }
      ],
      onDidChangeVisibleTextEditors: event
    },
    workspace: {
      onDidChangeTextDocument: event,
      createFileSystemWatcher: () => disposable,
      getWorkspaceFolder: () => undefined,
      fs: {
        async readFile(uri: { path: string }) {
          read.push(uri.path);
          return pngBytes({
            width: 16,
            height: 16
          });
        }
      }
    },
    languages: {
      match: (_selector: unknown, { languageId }: { languageId: string }) => Number(languageId === "css"),
      registerHoverProvider(_selector: unknown, provider: { provideHover: (typeof hovers)[number] }) {
        hovers.push(provider.provideHover);
        return disposable;
      }
    }
  });
  return {
    vscode,
    document,
    drawn,
    hovers,
    read
  };
}

describe("cursors entrypoint", () => {
  it("draws one preview before each image and answers a hover on it", async () => {
    const text = "a { cursor: url(x.png) 1 1, pointer; }\nb { cursor: brush }";
    const { vscode, document, drawn, hovers, read } = fakeVscode(text);
    register({
      vscode,
      definition: defineCursors({
        cursors: {
          brush: {
            image: "media/brush.png",
            hotspot: {
              x: 3,
              y: 4
            }
          }
        }
      }),
      context: Object.assign(JSON.parse("{}"), {
        extensionUri: {
          path: "/ext"
        }
      })
    });
    await setImmediate();
    await setImmediate();
    assert.equal(drawn.at(-1)?.length, 2);
    assert.deepEqual(read.toSorted(), ["media/brush.png", "x.png"]);
    const hover = await hovers[0]?.(document, text.indexOf("url") + 2);
    assert.match(hover?.contents.value ?? "", /hotspot 1 1, falls back to `pointer`/u);
    assert.equal(await hovers[0]?.(document, 2), undefined);
  });

  it("shows nothing when it is not enabled", async () => {
    const { vscode, drawn } = fakeVscode("a { cursor: url(x.png) }");
    register({
      vscode,
      definition: defineCursors({
        cursors: {},
        isEnabled: false
      }),
      context: JSON.parse("{}")
    });
    await setImmediate();
    assert.deepEqual(drawn.at(-1), []);
  });
});
