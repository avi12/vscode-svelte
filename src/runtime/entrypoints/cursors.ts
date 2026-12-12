// Previews the cursors a stylesheet names: the hover of each `cursor: url(...)` and of each cursor an extension names,
// and a small copy of its image before the value. All of it is disposed with the entrypoint, so a hot swap draws anew
import type { DecorationOptions, Disposable, TextDocument } from "vscode";

import { createCursorImages } from "./cursors/images.ts";
import { cursorPreview } from "./cursors/preview.ts";
import type { CursorPreview } from "./cursors/preview.ts";
import { cursorDeclarations } from "./cursors/scan.ts";
import type { Register } from "./registrations.ts";

// The documents a registration without a `selector` shows cursors in
const DEFAULT_CURSOR_LANGUAGES = ["css", "scss", "less", "svelte", "html", "vue"];
const IMAGE_FILES = "**/*.{cur,png,svg,ico,ani}";
const INLINE_MARGIN = "0 3px 0 0";

/** One value of a document with what it shows. */
interface Shown {
  start: number;
  end: number;
  preview: CursorPreview;
}

/** Registers an entrypoint that previews the cursors of the documents its selector matches. */
export function cursors({
  vscode,
  definition: { selector, cursors: table, isEnabled = true, when, onCursors },
  context
}: Parameters<Register<"cursors">>[0]) {
  const documentSelector = selector ?? DEFAULT_CURSOR_LANGUAGES;
  const type = vscode.window.createTextEditorDecorationType({});
  const reader = createCursorImages({
    vscode,
    table,
    extensionUri: context.extensionUri
  });
  let enabled = isEnabled;

  function matches(document: TextDocument) {
    return vscode.languages.match(documentSelector, document) > 0;
  }

  async function shownIn(document: TextDocument) {
    const isWanted = enabled && matches(document) && (!when || (await when(document)));
    if (!isWanted) {
      return [];
    }

    const shown: Shown[] = [];
    for (const declaration of cursorDeclarations(document.getText())) {
      for (const item of declaration.items) {
        const found = await reader.imageOf({
          item,
          document
        });
        if (!found?.image) {
          continue;
        }

        const preview = cursorPreview({
          label: item.text,
          image: found.image,
          hotspot: found.hotspot,
          fallback: declaration.fallback
        });
        shown.push({
          start: item.start,
          end: item.end,
          preview
        });
      }
    }

    return shown;
  }

  async function draw(document: TextDocument) {
    const shown = await shownIn(document);
    const options: DecorationOptions[] = shown.flatMap(({ start, preview }) => {
      if (preview.inline === undefined) {
        return [];
      }

      const position = document.positionAt(start);
      return [
        {
          range: new vscode.Range(position, position),
          renderOptions: {
            before: {
              contentIconPath: vscode.Uri.parse(preview.inline),
              width: "1em",
              height: "1em",
              margin: INLINE_MARGIN
            }
          }
        }
      ];
    });
    for (const editor of vscode.window.visibleTextEditors) {
      if (editor.document === document) {
        editor.setDecorations(type, options);
      }
    }
  }

  function refresh(document?: TextDocument) {
    const documents = document ? [document] : vscode.window.visibleTextEditors.map(editor => editor.document);
    for (const each of new Set(documents)) {
      draw(each).catch(error => console.error("The cursors could not be drawn", error));
    }
  }

  const watcher = vscode.workspace.createFileSystemWatcher(IMAGE_FILES);
  function forget() {
    reader.forget();
    refresh();
  }
  const registrations: Disposable[] = [
    type,
    watcher,
    watcher.onDidChange(forget),
    watcher.onDidCreate(forget),
    watcher.onDidDelete(forget),
    vscode.window.onDidChangeVisibleTextEditors(() => refresh()),
    vscode.workspace.onDidChangeTextDocument(change => refresh(change.document)),
    vscode.languages.registerHoverProvider(documentSelector, {
      async provideHover(document, position) {
        const offset = document.offsetAt(position);
        const here = (await shownIn(document)).filter(({ start, end }) => start <= offset && offset <= end);
        const [first] = here;
        if (!first) {
          return undefined;
        }

        const markdown = new vscode.MarkdownString(here.map(({ preview }) => preview.markdown).join("\n\n---\n\n"));
        markdown.supportHtml = true;
        return new vscode.Hover(
          markdown,
          new vscode.Range(document.positionAt(first.start), document.positionAt(first.end))
        );
      }
    })
  ];
  refresh();
  onCursors?.(context);
  return {
    dispose() {
      enabled = false;
      for (const registration of registrations) {
        registration.dispose();
      }
    }
  };
}
