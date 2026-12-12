// Writes the column of `defineGutterText` before the lines: one decoration type, whose `before` text each line sets,
// padded to one width so the code stays aligned. The popup, the CodeLens and the line menu come from the shared surface
import type * as vscodeTypes from "vscode";
import type { TextDocument } from "vscode";

import type { GutterTextLine } from "#entrypoint/gutter/gutter-text.ts";
import type { Register } from "#runtime/entrypoints/registrations.ts";

import type { GutterLines } from "./surface.ts";
import { gutterSurface } from "./surface.ts";
import { trackDocuments } from "./tracker.ts";

const DEFAULT_COLOR = "editorLineNumber.foreground";
const COLUMN_GAP = "0 1ch 0 0";
const CSS_COLOR = /^(?:#|rgb|hsl|hwb|lab|lch|oklab|oklch|color\()/iu;

/** A CSS colour as it is, else the id of a theme colour. */
export function colorOf({ vscode, color }: { vscode: typeof vscodeTypes; color: string }) {
  return CSS_COLOR.test(color) ? color : new vscode.ThemeColor(color);
}

/** The width of the column in characters: the one given, else the longest text. */
export function columnWidth({
  lines,
  width
}: {
  lines: readonly Pick<GutterTextLine, "text">[];
  width?: number | undefined;
}) {
  return width ?? Math.max(0, ...lines.map(({ text }) => text.length));
}

/** Registers an entrypoint that writes a column of text before the lines. */
export function gutterText({
  vscode,
  definition: { selector, run, width, isEnabled = true },
  context
}: Parameters<Register<"gutterText">>[0]) {
  const type = vscode.window.createTextEditorDecorationType({});

  async function ask(document: TextDocument) {
    if (!isEnabled) {
      return undefined;
    }

    const found = (await run(document, context)).filter(({ line }) => line >= 0 && line < document.lineCount);
    const lines: GutterLines = new Map(
      found.map(({ line, tooltip, onClick, text }) => [
        line,
        {
          texts: [tooltip === undefined ? {} : { tooltip }],
          actions: onClick
            ? [
                {
                  title: tooltip ?? text,
                  run: onClick
                }
              ]
            : []
        }
      ])
    );
    return {
      found,
      lines
    };
  }

  function optionsOf({ document, found }: { document: TextDocument; found: readonly GutterTextLine[] }) {
    const columns = columnWidth({
      lines: found,
      width
    });
    return found.map(({ line, text, color = DEFAULT_COLOR, background }) => ({
      range: document.lineAt(line).range.with({ end: document.lineAt(line).range.start }),
      renderOptions: {
        before: {
          contentText: text.padEnd(columns, " "),
          color: colorOf({
            vscode,
            color
          }),
          ...(background === undefined
            ? {}
            : {
                backgroundColor: colorOf({
                  vscode,
                  color: background
                })
              }),
          width: `${columns}ch`,
          margin: COLUMN_GAP
        }
      }
    }));
  }

  const tracker = trackDocuments({
    vscode,
    selector,
    ask,
    label: "gutter text",
    draw({ document, answer }) {
      const options = answer
        ? optionsOf({
            document,
            found: answer.found
          })
        : [];
      for (const editor of vscode.window.visibleTextEditors) {
        if (editor.document === document) {
          editor.setDecorations(type, options);
        }
      }

      surface.linesChanged();
    }
  });
  const surface = gutterSurface({
    vscode,
    selector,
    linesOf: document => tracker.answerOf(document)?.lines
  });
  return {
    dispose() {
      tracker.dispose();
      surface.dispose();
      type.dispose();
    }
  };
}
