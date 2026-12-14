// Draws what an editor previews entrypoint finds: in every visible editor of a matching document, again after each
// edit, and with the hover of each preview. All of it is disposed with the entrypoint, so a hot swap draws it anew

import type * as vscodeTypes from "vscode";
import type {
  DecorationInstanceRenderOptions,
  DecorationOptions,
  Position,
  TextDocument,
  TextEditorDecorationType,
  ThemableDecorationAttachmentRenderOptions
} from "vscode";

import type { EditorPreview, EditorPreviewsController } from "#entrypoint/registrations/platform.ts";
import { recordFileReads } from "#runtime/shared/file-reads.ts";

import { createFileDependencies } from "./previews/file-dependencies.ts";
import type { Register } from "./registrations.ts";

const DEFAULT_TYPE = "default";
const SWATCH_SIZE = "0.85em";
const SWATCH_OUTLINE = "1px solid #88888888";
const BEFORE_GAP = "0 3px 0 0";
const AFTER_GAP = "0 0 0 3px";

function attachmentOf({ preview, margin }: { preview: EditorPreview; margin: string }) {
  const { image, color, text, fontFamily } = preview;
  if (image) {
    return {
      contentIconPath: image,
      width: "1em",
      height: "1em",
      margin
    } satisfies ThemableDecorationAttachmentRenderOptions;
  }

  if (color) {
    return {
      contentText: " ",
      backgroundColor: color,
      border: SWATCH_OUTLINE,
      width: SWATCH_SIZE,
      height: SWATCH_SIZE,
      margin
    } satisfies ThemableDecorationAttachmentRenderOptions;
  }

  if (!text) {
    return undefined;
  }

  return {
    contentText: text,
    margin,
    // A decoration has no font option; VS Code writes this value into the style as it is
    ...(fontFamily && {
      textDecoration: `none; font-family: "${fontFamily}";`
    })
  } satisfies ThemableDecorationAttachmentRenderOptions;
}

/** The files on disk a preview was made of: its image, and what it names in `dependsOn`. */
function filesOf(preview: EditorPreview) {
  const uris = [...(preview.image ? [preview.image] : []), ...(preview.dependsOn ?? [])];
  return uris.filter(uri => uri.scheme === "file").map(uri => uri.fsPath);
}

function decorationOf({ vscode, preview }: { vscode: typeof vscodeTypes; preview: EditorPreview }) {
  const { range, placement = "before", renderOptions } = preview;
  const isAfter = placement === "after";
  const attachment = attachmentOf({
    preview,
    margin: isAfter ? AFTER_GAP : BEFORE_GAP
  });
  const made: DecorationInstanceRenderOptions = attachment ? { [isAfter ? "after" : "before"]: attachment } : {};
  // The attachment's own options are merged, not replaced, so a `color` given here leaves the preview's `contentText`
  const merged: DecorationInstanceRenderOptions = {
    ...made,
    ...renderOptions,
    ...(made.before || renderOptions?.before
      ? {
          before: {
            ...made.before,
            ...renderOptions?.before
          }
        }
      : {}),
    ...(made.after || renderOptions?.after
      ? {
          after: {
            ...made.after,
            ...renderOptions?.after
          }
        }
      : {})
  };
  const anchor = isAfter ? range.end : range.start;
  const isOnRange = placement === "range";
  return {
    range: isOnRange ? range : new vscode.Range(anchor, anchor),
    renderOptions: merged
  } satisfies DecorationOptions;
}

/** Registers an entrypoint that draws previews inside the editor. */
export function editorPreviews({
  vscode,
  definition: { selector, types = {}, find, setup, onDidChange, hasHover = true, isEnabled = true, onPreviews },
  context
}: Parameters<Register<"editorPreviews">>[0]) {
  const decorationTypes = new Map<string, TextEditorDecorationType>(
    Object.entries({
      [DEFAULT_TYPE]: {},
      ...types
    }).map(([name, options]) => [name, vscode.window.createTextEditorDecorationType(options)])
  );
  // The latest search of each document: an older one that ends later is dropped
  const searches = new WeakMap<TextDocument, symbol>();
  // The files `find` named through a helper such as `videoPreview`, by document: they are dependencies of its previews
  const named = new WeakMap<TextDocument, Set<string>>();
  // Made once; every search waits for it
  const state = Promise.resolve(setup?.(context));
  // A failed setup is reported by each search that waits for it, not as an unhandled rejection of its own
  state.catch(() => undefined);
  let isDisposed = false;
  let enabled = isEnabled;
  // The files the drawn previews were made of, watched while an editor shows the document: a change draws it again
  const dependencies = createFileDependencies<TextDocument>({
    ports: {
      watch(folder, listener) {
        const watcher = vscode.workspace.createFileSystemWatcher(
          new vscode.RelativePattern(vscode.Uri.file(folder), "*")
        );
        const registrations = [
          watcher,
          watcher.onDidChange(uri => listener(uri.fsPath)),
          watcher.onDidCreate(uri => listener(uri.fsPath)),
          watcher.onDidDelete(uri => listener(uri.fsPath))
        ];
        return {
          dispose() {
            for (const registration of registrations) {
              registration.dispose();
            }
          }
        };
      },
      async sizeOf(file) {
        try {
          return (await vscode.workspace.fs.stat(vscode.Uri.file(file))).size;
        } catch {
          return undefined;
        }
      }
    },
    onChanged(documents) {
      for (const document of documents) {
        refresh(document);
      }
    }
  });

  function matches(document: TextDocument) {
    return vscode.languages.match(selector, document) > 0;
  }

  function editorsOf(document: TextDocument) {
    return vscode.window.visibleTextEditors.filter(editor => editor.document === document);
  }

  function visibleDocuments() {
    return [...new Set(vscode.window.visibleTextEditors.map(editor => editor.document))];
  }

  async function previewsOf(document: TextDocument) {
    const isWanted = enabled && matches(document);
    if (!isWanted) {
      return [];
    }

    const { result, files } = await recordFileReads(async () =>
      find(document, {
        context,
        editors: editorsOf(document),
        state: await state
      })
    );
    named.set(document, files);
    return result;
  }

  /** An image file is asked for again by its modified time, so an edit of the file is not served from the cache. */
  async function stamped(previews: readonly EditorPreview[]) {
    return Promise.all(
      previews.map(async preview => {
        const { image } = preview;
        if (image?.scheme !== "file") {
          return preview;
        }

        try {
          const { mtime } = await vscode.workspace.fs.stat(image);
          return {
            ...preview,
            image: image.with({ query: `v=${mtime}` })
          };
        } catch {
          return preview;
        }
      })
    );
  }

  function paint({ document, previews }: { document: TextDocument; previews: readonly EditorPreview[] }) {
    const byType = new Map<string, DecorationOptions[]>([...decorationTypes.keys()].map(name => [name, []]));
    for (const preview of previews) {
      byType.get(preview.type ?? DEFAULT_TYPE)?.push(
        decorationOf({
          vscode,
          preview
        })
      );
    }

    for (const editor of editorsOf(document)) {
      for (const [name, decorations] of byType) {
        const type = decorationTypes.get(name);
        if (type) {
          editor.setDecorations(type, decorations);
        }
      }
    }
  }

  async function draw(document: TextDocument) {
    const search = Symbol("search");
    searches.set(document, search);
    const previews = await stamped(await previewsOf(document));
    const isStale = isDisposed || searches.get(document) !== search;
    if (isStale) {
      return;
    }

    dependencies.set({
      document,
      files: [...previews.flatMap(filesOf), ...(named.get(document) ?? [])]
    });
    paint({
      document,
      previews
    });
  }

  function refresh(document?: TextDocument) {
    for (const each of document ? [document] : visibleDocuments()) {
      if (matches(each)) {
        draw(each).catch(error => console.error("The editor previews could not be drawn", error));
      }
    }
  }

  function clear(document?: TextDocument) {
    for (const each of document ? [document] : visibleDocuments()) {
      // A search still running would draw over the clearing
      searches.delete(each);
      paint({
        document: each,
        previews: []
      });
    }
  }

  async function hoverAt({ document, position }: { document: TextDocument; position: Position }) {
    const hovered = (await previewsOf(document)).filter(preview => preview.hover && preview.range.contains(position));
    const [first] = hovered;
    if (!first) {
      return undefined;
    }

    return new vscode.Hover(
      hovered.flatMap(preview => preview.hover ?? []),
      first.range
    );
  }

  const controller: EditorPreviewsController = {
    types: decorationTypes,
    get enabled() {
      return enabled;
    },
    set enabled(value) {
      enabled = value;

      if (value) {
        refresh();
      } else {
        clear();
      }
    },
    refresh,
    clear,
    previewsOf
  };

  const registrations = [
    ...decorationTypes.values(),
    vscode.window.onDidChangeVisibleTextEditors(() => {
      dependencies.retain(new Set(visibleDocuments()));
      refresh();
    }),
    vscode.window.onDidChangeActiveColorTheme(() => refresh()),
    vscode.workspace.onDidChangeTextDocument(({ document }) => refresh(document)),
    vscode.workspace.onDidChangeConfiguration(() => refresh()),
    ...(hasHover
      ? [
          vscode.languages.registerHoverProvider(selector, {
            provideHover: (document, position) =>
              hoverAt({
                document,
                position
              })
          })
        ]
      : []),
    ...(onDidChange ? [onDidChange(() => refresh())] : [])
  ];
  onPreviews?.(controller, context);
  refresh();
  return {
    dispose() {
      isDisposed = true;
      dependencies.close();
      for (const registration of registrations) {
        registration.dispose();
      }
    }
  };
}
