// The entrypoint that gives each colour a document writes a square that opens the colour picker: VS Code's
// `DocumentColorProvider`, which draws the square before the colour's text
import type { DocumentSelector, TextDocument } from "vscode";

import { EntrypointKind } from "#entrypoint/kinds.ts";

/** A stretch of the document (offsets) that stands for a colour, and the colour as `#rrggbb` or `#rrggbbaa`. */
export interface ColorInformation {
  start: number;
  end: number;
  color: `#${string}`;
}

/** The colour the user picked for a stretch of a document, which `present` writes as text. */
export interface ColorChange extends ColorInformation {
  document: TextDocument;
}

/** What `defineColors` takes. */
export interface ColorsRegistration {
  /** The documents to look in; every file when not given. */
  selector?: DocumentSelector;
  /** The colours of a document. */
  run(document: TextDocument): readonly ColorInformation[] | Promise<readonly ColorInformation[]>;
  /** The text a picked colour is written as; `#rrggbb` (or `#rrggbbaa` when not opaque) when not given or `undefined`. */
  present?(change: ColorChange): string | undefined | Promise<string | undefined>;
}

/**
 * An entrypoint that shows a colour square beside each colour a document names; a click opens the picker, and the
 * picked colour is written back.
 *
 * @example
 * export default defineColors({
 *   run: document => [...document.getText().matchAll(/#[\da-f]{6}\b/giu)].map(m => ({ start: m.index, end: m.index + 7, color: m[0] }))
 * });
 */
export function defineColors(registration: ColorsRegistration) {
  return {
    ...registration,
    kind: EntrypointKind.COLORS
  } as const;
}
