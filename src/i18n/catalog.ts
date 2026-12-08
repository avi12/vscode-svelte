// Build-time side of chrome.i18n: reads `_locales/<locale>/messages.json`, has them checked and writes `package.nls*.json`
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import * as z from "zod";

import { MANIFEST_FILE } from "#shared/manifest/manifest.ts";
import { Check, runCheck } from "#shared/native/native-check.ts";

import { formatMessage } from "./syntax/format.ts";
import type { Catalog } from "./syntax/format.ts";
import { normalizeLocale } from "./syntax/locale.ts";

/** The folder of the catalogs, in the extension folder. */
export const LOCALES_FOLDER = "_locales";
const MESSAGES_FILE = "messages.json";
const DEFAULT_LOCALE_KEY = "default_locale";

const entrySchema = z.looseObject({
  message: z.string(),
  placeholders: z.record(z.string(), z.looseObject({ content: z.string() })).optional()
});
const catalogSchema = z.record(z.string(), entrySchema);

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

function report(root: string) {
  return runCheck({
    check: Check.I18N,
    root,
    schema: reportSchema
  });
}

/**
 * Everything wrong with the catalogs: a key a locale lacks or has beyond the default's, a placeholder set that
 * differs, a `__MSG_x__` or `%x%` without a key, and a default key nothing uses (the manifest and `getMessage`
 * calls in the sources are the users). `vscode-dev check i18n` is the check.
 */
export function i18nProblems(root: string) {
  return report(root).problems;
}

/** The catalogs of the extension by locale (`en`, `he`, `pt_BR`); empty when it has no `_locales` folder. */
export function readCatalogs(root: string) {
  const folder = path.join(root, LOCALES_FOLDER);
  const catalogs = new Map<string, Catalog>();
  if (!existsSync(folder)) {
    return catalogs;
  }

  for (const locale of readdirSync(folder)) {
    const file = path.join(folder, locale, MESSAGES_FILE);
    if (existsSync(file)) {
      catalogs.set(normalizeLocale(locale), catalogSchema.parse(JSON.parse(readFileSync(file, "utf8"))));
    }
  }
  return catalogs;
}

/** `default_locale` of the manifest, normalised; `undefined` when it names none. */
export function readDefaultLocale(manifest: Record<string, unknown>) {
  const value = manifest[DEFAULT_LOCALE_KEY];
  return typeof value === "string" ? normalizeLocale(value) : undefined;
}

/** Turns `__MSG_key__` anywhere in a manifest into VS Code's `%key%`, which it resolves from `package.nls.json`. */
export function toNlsReferences(manifest: unknown) {
  return JSON.parse(JSON.stringify(manifest).replaceAll(/__MSG_([\w@]+)__/gu, "%$1%"));
}

/**
 * Writes `package.nls.json` (the default locale) and `package.nls.<locale>.json` for every other catalog, with the
 * messages the manifest refers to, and rewrites `__MSG_key__` in `package.json` as `%key%`. Idempotent. Returns
 * the files written.
 */
export function syncManifestTranslations(root: string) {
  const catalogs = readCatalogs(root);
  const manifestFile = path.join(root, MANIFEST_FILE);
  const manifest: Record<string, unknown> = JSON.parse(readFileSync(manifestFile, "utf8"));
  const defaultLocale = readDefaultLocale(manifest);
  if (catalogs.size === 0 || defaultLocale === undefined) {
    return [];
  }

  const { references: keys } = report(root);
  const written: string[] = [];
  for (const [locale, catalog] of catalogs) {
    const file = path.join(
      root,
      locale === defaultLocale ? "package.nls.json" : `package.nls.${locale.replace("_", "-")}.json`
    );
    const content = Object.fromEntries(
      keys.flatMap(key => (catalog[key] === undefined ? [] : [[key, formatMessage({ entry: catalog[key] })]]))
    );
    writeIfChanged({
      file,
      text: `${JSON.stringify(content, undefined, 2)}\n`,
      written
    });
  }

  // A manifest with no `__MSG_key__` keeps its own formatting
  const references = toNlsReferences(manifest);
  if (JSON.stringify(references) !== JSON.stringify(manifest)) {
    writeIfChanged({
      file: manifestFile,
      text: `${JSON.stringify(references, undefined, 2)}\n`,
      written
    });
  }

  return written;
}

function writeIfChanged({ file, text, written }: { file: string; text: string; written: string[] }) {
  if (existsSync(file) && readFileSync(file, "utf8") === text) {
    return;
  }

  writeFileSync(file, text);
  written.push(file);
}
