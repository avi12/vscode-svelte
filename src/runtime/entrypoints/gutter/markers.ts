// Draws the icons of `defineMarkers` in the gutter: one decoration type per distinct icon and alignment, made once and
// disposed with the entrypoint, so a hot swap draws anew. The popup, the CodeLens and the line menu come from the
// shared surface
import type { TextDocument, TextEditorDecorationType } from "vscode";

import type { GutterAlignmentValue, LineMarker } from "#entrypoint/gutter/markers.ts";
import type { Icon } from "#entrypoint/icons/icon.ts";
import type { Register } from "#runtime/entrypoints/registrations.ts";
import { iconKey, iconUri, isIcon } from "#runtime/shared/icons/icon.ts";

import { actionsOf, groupBy, lineOfMarker } from "./actions.ts";
import { openTargets } from "./open-target.ts";
import { gutterSurface } from "./surface.ts";
import { trackDocuments } from "./tracker.ts";

// What a marker without an icon (or with a codicon, which a gutter image cannot draw) shows
const DOT_ICON: Icon = {
  svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="4" fill="#888"/></svg>'
};
// `GutterAlignment` as `gutterIconSize` takes it; typed by the enum, since the runtime imports only types from it
const SIZE_OF_ALIGNMENT: Readonly<Record<GutterAlignmentValue, string>> = {
  center: "auto",
  fit: "contain",
  fill: "100%"
};
const DEFAULT_ALIGNMENT: GutterAlignmentValue = "center";

/** Registers an entrypoint that draws icons in the gutter. */
export function markers({
  vscode,
  definition: { selector, run, hasCodeLens, lineMenuCommand },
  context
}: Parameters<Register<"markers">>[0]) {
  const types = new Map<string, TextEditorDecorationType>();

  function typeOf(marker: LineMarker) {
    const icon = marker.icon !== undefined && isIcon(marker.icon) ? marker.icon : DOT_ICON;
    const alignment = marker.alignment ?? DEFAULT_ALIGNMENT;
    const key = `${alignment} ${iconKey(icon)}`;
    const known = types.get(key);
    if (known) {
      return known;
    }

    const { extensionUri } = context;
    const uri =
      iconUri({
        vscode,
        icon,
        extensionUri
      }) ??
      iconUri({
        vscode,
        icon: DOT_ICON,
        extensionUri
      });
    const made = vscode.window.createTextEditorDecorationType({
      ...(uri === undefined ? {} : { gutterIconPath: uri }),
      gutterIconSize: SIZE_OF_ALIGNMENT[alignment]
    });
    types.set(key, made);
    return made;
  }

  async function ask(document: TextDocument) {
    const found = await run(document, context);
    const placed = found.map(marker => ({
      marker,
      line: lineOfMarker({
        marker,
        lineAt: offset => document.positionAt(offset).line
      })
    }));
    const markers = placed.filter(({ line }) => line >= 0 && line < document.lineCount);
    const byLine = groupBy({
      values: markers,
      keyOf: ({ line }) => line
    });
    const lines = new Map(
      [...byLine].map(([line, here]) => {
        const lineMarkers = here.map(({ marker }) => marker);
        const actions = actionsOf({
          markers: lineMarkers,
          open: targets =>
            openTargets({
              vscode,
              targets,
              from: document
            })
        });
        return [
          line,
          {
            texts: lineMarkers,
            actions
          }
        ] as const;
      })
    );
    return {
      markers,
      lines
    };
  }

  const tracker = trackDocuments({
    vscode,
    selector,
    ask,
    label: "gutter markers",
    draw({ document, answer }) {
      const byType = groupBy({
        values: answer?.markers ?? [],
        keyOf: ({ marker }) => typeOf(marker)
      });
      for (const editor of vscode.window.visibleTextEditors) {
        if (editor.document !== document) {
          continue;
        }

        for (const type of types.values()) {
          const here = byType.get(type) ?? [];
          editor.setDecorations(
            type,
            here.map(({ line }) => document.lineAt(line).range)
          );
        }
      }

      surface.linesChanged();
    }
  });
  const surface = gutterSurface({
    vscode,
    selector,
    linesOf: document => tracker.answerOf(document)?.lines,
    hasCodeLens,
    lineMenuCommand
  });
  return {
    dispose() {
      tracker.dispose();
      surface.dispose();
      for (const type of types.values()) {
        type.dispose();
      }
    }
  };
}
