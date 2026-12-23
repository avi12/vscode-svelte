// The entrypoint that writes a column of text at the start of lines, as blame does: per-line text, colours, a tooltip
// and a click. VS Code has no text in the gutter, so the column is drawn at the start of the text area, before the code
import type { ExtensionContext, TextDocument } from "vscode";

import { EntrypointKind } from "#entrypoint/kinds.ts";
import { type FileTargets, selectorEntry } from "#entrypoint/targets.ts";

import type { GutterClick } from "./markers.ts";

/** The text of one line of the column. */
export interface GutterTextLine {
  /** The line, from zero. */
  line: number;
  text: string;
  /**
   * Any CSS colour (`red`, `#f00`, `color-mix(in oklab, red, blue)`, `var(--vscode-charts-red)`), or a theme colour id
   * such as `editorLineNumber.foreground`; the line numbers' colour when not given.
   */
  color?: string;
  /** The same, for the background. */
  background?: string;
  /** Plain text shown when the pointer rests on the line. */
  tooltip?: string;
  /** Runs on a click, offered in the popup and the CodeLens. */
  onClick?(click: GutterClick): unknown;
}

/** What `defineGutterText` takes. */
export interface GutterTextRegistration extends FileTargets {
  /** The lines of a document; asked again as it changes. */
  run(
    document: TextDocument,
    context: ExtensionContext
  ): readonly GutterTextLine[] | Promise<readonly GutterTextLine[]>;
  /** The width of the column in characters, so the code stays aligned; the longest text when not given. */
  width?: number;
  /** Whether the column shows; on unless `false`. A hot swap with another value turns it on or off. */
  isEnabled?: boolean;
}

/**
 * An entrypoint that writes a column of text before the lines of a document, such as authors, timings or coverage,
 * with colours, a tooltip and a click.
 *
 * @example
 * export default defineGutterText({
 *   run: document => [{ line: 0, text: "avi 2d", color: "charts.blue", tooltip: "Last changed two days ago" }]
 * });
 */
export function defineGutterText({ filePatterns, languages, ...registration }: GutterTextRegistration) {
  return {
    ...registration,
    ...selectorEntry({
      filePatterns,
      languages
    }),
    kind: EntrypointKind.GUTTER_TEXT
  } as const;
}
