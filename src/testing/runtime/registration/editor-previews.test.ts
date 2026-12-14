import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { describe, it } from "node:test";
import { setImmediate } from "node:timers/promises";

import {
  defineEditorPreviews,
  type EditorPreview,
  type EditorPreviewsController
} from "#entrypoint/registrations/platform.ts";
import type * as registrations from "#runtime/entrypoints/registrations.ts";

const load = createRequire(import.meta.url);
const { register }: typeof registrations = load("#runtime/entrypoints/registrations.ts");

/** A `vscode` with one visible editor, which keeps what is drawn in it. */
function oneEditor() {
  const drawn: unknown[][] = [];
  const hovers: ((document: unknown, position: unknown) => Promise<unknown>)[] = [];
  const document = { languageId: "css" };
  const disposable = { dispose() {} };
  function event() {
    return disposable;
  }

  const vscode = Object.assign(JSON.parse("{}"), {
    Range: class {
      start: unknown;
      constructor(start: unknown) {
        this.start = start;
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
      onDidChangeVisibleTextEditors: event,
      onDidChangeActiveColorTheme: event
    },
    workspace: {
      onDidChangeTextDocument: event,
      onDidChangeConfiguration: event
    },
    languages: {
      match: (selector: { language: string }[], { languageId }: { languageId: string }) =>
        Number(selector.some(({ language }) => language === languageId)),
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
    hovers
  };
}

function rangeAt(start: number) {
  return Object.assign(JSON.parse(`{ "start": ${start}, "end": ${start + 1} }`), { contains: () => true });
}

async function drawn({ language, preview }: { language: string; preview: Omit<EditorPreview, "range"> }) {
  const editor = oneEditor();
  const range = rangeAt(3);
  register({
    vscode: editor.vscode,
    definition: defineEditorPreviews({
      languages: [language],
      find: () => [
        {
          range,
          ...preview
        }
      ]
    }),
    context: JSON.parse("{}")
  });
  await setImmediate();
  return editor;
}

describe("editor previews", () => {
  it("draws a color as a square before the range", async () => {
    const editor = await drawn({
      language: "css",
      preview: {
        color: "red"
      }
    });
    assert.match(JSON.stringify(editor.drawn), /"start":3.*"backgroundColor":"red"/);
  });

  it("draws text in the font it names", async () => {
    const editor = await drawn({
      language: "css",
      preview: {
        text: "A",
        fontFamily: "Icons"
      }
    });
    assert.match(JSON.stringify(editor.drawn), /"contentText":"A".*font-family: \\"Icons\\"/);
  });

  it("merges the render options of the attachment over what the preview makes, not instead of it", async () => {
    const editor = await drawn({
      language: "css",
      preview: {
        text: "A",
        renderOptions: {
          before: {
            color: "red"
          }
        }
      }
    });
    assert.match(JSON.stringify(editor.drawn), /"before":\{[^}]*"contentText":"A"[^}]*"color":"red"/);
  });

  it("makes the setup once, and hands what it made to every search", async () => {
    const editor = oneEditor();
    const seen: unknown[] = [];
    let made = 0;
    register({
      vscode: editor.vscode,
      definition: defineEditorPreviews({
        languages: ["css"],
        setup: async () => ({ id: ++made }),
        find(_document, { state }) {
          seen.push(state);
          return [];
        }
      }),
      context: JSON.parse("{}")
    });
    await setImmediate();
    await editor.hovers[0]?.(editor.document, rangeAt(0));
    assert.equal(made, 1);
    assert.deepEqual(seen, [{ id: 1 }, { id: 1 }]);
  });

  it("leaves a document the selector does not match", async () => {
    const editor = await drawn({
      language: "json",
      preview: {
        color: "red"
      }
    });
    assert.deepEqual(editor.drawn, []);
  });

  it("draws after the range, and on the range itself with the named type", async () => {
    const editor = await drawn({
      language: "css",
      preview: {
        color: "red",
        placement: "after"
      }
    });
    assert.match(JSON.stringify(editor.drawn), /"start":4.*"after":\{.*"backgroundColor":"red"/);
  });

  it("gives a controller that clears, turns off and refreshes", async () => {
    const editor = oneEditor();
    let controller: EditorPreviewsController | undefined;
    register({
      vscode: editor.vscode,
      definition: defineEditorPreviews({
        languages: ["css"],
        find: () => [
          {
            range: rangeAt(3),
            color: "red"
          }
        ],
        onPreviews(given) {
          controller = given;
        }
      }),
      context: JSON.parse("{}")
    });
    await setImmediate();
    assert.ok(controller);
    controller.enabled = false;
    assert.deepEqual(editor.drawn.at(-1), []);
    assert.deepEqual(await controller.previewsOf(JSON.parse(JSON.stringify(editor.document))), []);
    controller.enabled = true;
    await setImmediate();
    assert.match(JSON.stringify(editor.drawn.at(-1)), /backgroundColor/);
    assert.ok(controller.types.has("default"));
  });

  it("answers the hover of the preview under the pointer", async () => {
    const editor = await drawn({
      language: "css",
      preview: {
        hover: "**red**"
      }
    });
    const hover = await editor.hovers[0]?.(editor.document, 0);
    assert.match(JSON.stringify(hover), /\*\*red\*\*/);
  });
});
