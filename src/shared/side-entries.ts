// The entrypoints beside the host modules and pages, `<name>.<kind>.ts`. `vscode-dev` defines them, once: this only
// reads its answer
import * as z from "zod";

import { Check, runCheck } from "#shared/native/native-check.ts";

/** What runs an entry's bundle. */
export const SideKind = {
  RENDERER: "renderer",
  PREVIEW: "preview",
  SERVER: "server",
  WORKER: "worker",
  TYPESCRIPT_PLUGIN: "tsplugin"
} as const;

const sideEntrySchema = z.object({
  kind: z.enum(SideKind),
  name: z.string(),
  /** Its source, absolute. */
  file: z.string(),
  /** Its bundle, from the extension folder. */
  output: z.string()
});

export const sideEntriesSchema = z.array(sideEntrySchema);

/** One entrypoint beside the host modules and pages. */
export type SideEntry = z.infer<typeof sideEntrySchema>;

/** The entrypoints of the extension in `root` beside the host modules and pages. */
export function sideEntrypointsOf(root: string) {
  return runCheck({
    check: Check.ENTRIES,
    root,
    schema: sideEntriesSchema
  });
}
