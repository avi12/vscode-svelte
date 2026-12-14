// The entrypoint that puts icons in the gutter beside lines: any image, a tooltip, a click that runs the extension's
// code or opens a place, a popup and a menu. VS Code has no click on the gutter, so the click and the menu are reached
// through the hover, an optional CodeLens and the line number's right-click menu (see `docs/guide/gutter.md`)
import type { ExtensionContext, TextDocument } from "vscode";

import type { Icon } from "#entrypoint/icons/icon.ts";
import { EntrypointKind } from "#entrypoint/kinds.ts";
import { type FileTargets, selectorEntry } from "#entrypoint/targets.ts";

/** Where an icon sits in the gutter, the closed set VS Code's `gutterIconSize` reaches. */
export const GutterAlignment = {
  /** At its own size, centred. */
  CENTER: "center",
  /** Scaled to fit the gutter, keeping its aspect. */
  FIT: "fit",
  /** Stretched to fill the gutter. */
  FILL: "fill"
} as const;

/** One of `GutterAlignment`. */
export type GutterAlignmentValue = (typeof GutterAlignment)[keyof typeof GutterAlignment];

/** A press on a gutter icon: the document and the line (from zero) whose icon was pressed. */
export interface GutterClick {
  line: number;
  document: TextDocument;
}

/** A place a click leads to: a file, and where in it (offsets; `0` when not given). */
export interface LinkTarget {
  path: string;
  start?: number;
  end?: number;
}

/** An entry of a marker's menu. */
export interface GutterMenuItem {
  title: string;
  run(click: GutterClick): unknown;
}

/** An icon in the gutter beside a line, with what a press on it does. */
export interface LineMarker {
  /** Any offset in the line the icon stands beside; `line` wins when both are given. */
  offset?: number;
  /** The line, from zero. */
  line?: number;
  /** The image; a dot in the editor's foreground colour when not given. */
  icon?: Icon;
  /** Plain text shown when the pointer rests on the line. */
  tooltip?: string;
  /** What a screen reader says for it; the tooltip, else "Gutter marker", when not given. */
  label?: string;
  /** Markdown shown in the popup of the click, below the tooltip. */
  popup?: string;
  /** Runs on a click; with `target` too, both happen. */
  onClick?(click: GutterClick): unknown;
  /** Where a click leads: one place, or several to choose from. */
  target?: LinkTarget | LinkTarget[];
  /** The entries of the marker's menu, offered in the popup and from the line number's right-click menu. */
  menu?: GutterMenuItem[];
  /** How the icon fits the gutter; `center` when not given. */
  alignment?: GutterAlignmentValue;
}

/** What `defineMarkers` takes. */
export interface MarkersRegistration extends FileTargets {
  /** The markers of a document; asked again as it changes. */
  run(document: TextDocument, context: ExtensionContext): readonly LineMarker[] | Promise<readonly LineMarker[]>;
  /** Shows a CodeLens above each marker that has a click, so a keyboard reaches it too; off unless `true`. */
  hasCodeLens?: boolean;
  /**
   * A command id the framework registers for the line number's right-click menu: list it under
   * `contributes.menus["editor/lineNumber/context"]` in `package.json`, and it offers the markers of that line.
   */
  lineMenuCommand?: string;
}

/**
 * An entrypoint that draws icons in the gutter beside lines: a codicon, svg, png, data URI, text or font glyph, with a
 * tooltip, a click (code or a place to open), a popup and a menu. It redraws as the document changes and anew on a
 * hot swap.
 *
 * @example
 * export default defineMarkers({
 *   run: document => [{ line: 0, icon: "$(bug)", tooltip: "Starts here", onClick: ({ line }) => console.log(line) }]
 * });
 */
export function defineMarkers({ filePatterns, languages, ...registration }: MarkersRegistration) {
  return {
    ...registration,
    ...selectorEntry({
      filePatterns,
      languages
    }),
    kind: EntrypointKind.MARKERS
  } as const;
}
