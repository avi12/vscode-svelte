// What the manifest names that must exist or be well formed, whatever the entrypoints register: contributed files, the
// kinds of extension host, proposed APIs and workspace capabilities. `vscode-dev check manifest` is the check. What the
// entrypoints need of the manifest is checked while they run, in `#runtime/entrypoints/contributions.cjs`
import * as z from "zod";

import { Check, runCheck } from "#shared/native/native-check.ts";

/** How serious a problem is: an error fails a build, a warning is printed. */
export const Severity = {
  ERROR: "error",
  WARNING: "warning"
} as const;

const problemsSchema = z.array(
  z.object({
    severity: z.enum(Severity),
    message: z.string()
  })
);

/** The mistakes in the manifest of the extension in `root`. */
export function checkManifest(root: string) {
  return runCheck({
    check: Check.MANIFEST,
    root,
    schema: problemsSchema
  });
}
