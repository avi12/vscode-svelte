// Build-time side of chrome.i18n: `vscode-dev` checks the `_locales/<locale>/messages.json` catalogs and writes `package.nls*.json`
import * as z from "zod";

import { Check, runCheck } from "#shared/native/native-check.ts";
import { runNative } from "#shared/native/native-run.ts";

/** What is wrong with a key of a locale, as `vscode-dev check i18n` names it. */
const Reason = {
  MISSING: "missing",
  EXTRA: "extra",
  UNUSED: "unused",
  UNKNOWN_REFERENCE: "unknown-reference",
  PLACEHOLDERS: "placeholders"
} as const;

const problemSchema = z.object({
  locale: z.string(),
  key: z.string(),
  reason: z.enum(Reason)
});

/** One thing wrong with the catalogs; the build and the test fail on any. */
export type I18nProblem = z.infer<typeof problemSchema>;

const reportSchema = z.object({
  problems: z.array(problemSchema),
  /** The keys the manifest refers to, as `__MSG_key__` or VS Code's own `%key%`. */
  references: z.array(z.string())
});

/**
 * Everything wrong with the catalogs: a key a locale lacks or has beyond the default's, a placeholder set that
 * differs, a `__MSG_x__` or `%x%` without a key, and a default key nothing uses (the manifest and `getMessage`
 * calls in the sources are the users). `vscode-dev check i18n` is the check.
 */
export function i18nProblems(root: string) {
  return runCheck({
    check: Check.I18N,
    root,
    schema: reportSchema
  }).problems;
}

/**
 * Writes `package.nls.json` (the default locale) and `package.nls.<locale>.json` for every other catalog, with the
 * messages the manifest refers to, and rewrites `__MSG_key__` in `package.json` as `%key%`. Idempotent. Returns
 * the files written. `vscode-dev sync i18n` does it.
 */
export function syncManifestTranslations(root: string) {
  return runNative({
    args: ["sync", "i18n"],
    root,
    schema: z.array(z.string())
  });
}
