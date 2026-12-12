// What an inset's shell tells its page. The host writes it into the shell and the page reads it back, so both ends
// share this module; no `vscode` and no DOM here
import * as z from "zod/mini";

import { createGuard } from "#lib/zod-guard.ts";

/** The `meta` of an inset's shell. */
export const INSET_META = "vscode-svelte-inset";

const insetShell = z.object({
  /** The width of the editor's characters, in pixels; what the minimap's width follows. */
  characterWidth: z.number(),
  /** The minimap to the right of the code, which lies over the inset once code scrolls sideways. */
  minimap: z.optional(
    z.object({
      maxColumn: z.number(),
      scale: z.number()
    })
  ),
  /** What `setState` kept in the page this one replaces. */
  state: z.optional(z.unknown()),
  /** Whether the shell's preview is a picture of the page this one replaces, which has to go once this one drew. */
  isSnapshot: z.optional(z.boolean())
});

/** What an inset's page is told by its shell. */
export type InsetShell = z.infer<typeof insetShell>;

const isInsetShell = createGuard(insetShell);

/** The shell's `meta` element; its content is URI-encoded, so no state can end the attribute. */
export function insetMeta(shell: InsetShell) {
  return `<meta name="${INSET_META}" content="${encodeURIComponent(JSON.stringify(shell))}">`;
}

/** What {@link insetMeta} wrote in its `content`; undefined for anything else. */
export function readInsetContent(content: string) {
  const shell: unknown = JSON.parse(decodeURIComponent(content));
  return isInsetShell(shell) ? shell : undefined;
}
