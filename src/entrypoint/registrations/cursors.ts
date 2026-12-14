// The entrypoint that shows the cursors a stylesheet names: the image of each `cursor: url(...)` and of each cursor an
// extension defines by name, in the hover and in a small preview before the value
import type { ExtensionContext, TextDocument } from "vscode";

import { EntrypointKind } from "#entrypoint/kinds.ts";
import { type FileTargets, selectorEntry } from "#entrypoint/targets.ts";

/** The pixel of a cursor image that points at what is clicked, counted from its top left corner. */
export interface CursorHotspot {
  x: number;
  y: number;
}

/** One cursor an extension defines by name. */
export interface CursorDefinition {
  /** The image: `.cur`, `.png`, `.svg`, `.ico` or `.ani`; a path from the extension's folder, or an absolute one. */
  image: string;
  /** The pixel that points; the `.cur` file's own when not given, else the top left corner. */
  hotspot?: CursorHotspot;
}

/** What `defineCursors` takes. */
export interface CursorsRegistration extends FileTargets {
  /** The named cursors, by the name that `cursor: <name>` is written with. May be empty: `url()` cursors show anyway. */
  cursors: Record<string, CursorDefinition>;
  /** Whether a matching document shows them, such as only the files of one project; every one when not given. */
  when?(document: TextDocument): boolean | Promise<boolean>;
  /** Whether the previews show; on unless `false`. */
  isEnabled?: boolean;
  /** Runs once with the context, to read from or to add disposables to. */
  onCursors?(context: ExtensionContext): void;
}

/**
 * An entrypoint that previews the cursors of a stylesheet: the real image at its real size with its hotspot marked and
 * the fallback keyword drawn, in the hover and as a small image before the value. It previews `cursor: url(file.cur)`
 * in `.css`, `.scss`, `.less`, `<style>` and `style=`, and each name in `cursors` that `cursor` is given.
 *
 * @example
 * export default defineCursors({
 *   cursors: { "grab-brush": { image: "media/brush.cur", hotspot: { x: 2, y: 30 } } }
 * });
 */
export function defineCursors({ filePatterns, languages, ...registration }: CursorsRegistration) {
  return {
    ...registration,
    ...selectorEntry({
      filePatterns,
      languages
    }),
    kind: EntrypointKind.CURSORS
  } as const;
}
