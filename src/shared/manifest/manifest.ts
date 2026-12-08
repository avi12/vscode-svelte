import { readFileSync } from "node:fs";
import path from "node:path";

import * as z from "zod";

/** The extension's manifest, in its folder. */
export const MANIFEST_FILE = "package.json";

/** VS Code loads a `.cjs` entry as CommonJS whatever the package's `type`. */
const COMMON_JS_EXTENSION = ".cjs";
/** And an `.mjs` entry as an ES module, in the Node extension host only, from VS Code 1.100. */
const ES_MODULE_EXTENSION = ".mjs";

/** The manifest's `main`: the entry VS Code runs, which the build writes as the module format its extension names. */
export const mainSchema = z
  .string()
  .check(
    z.regex(
      /\.[cm]js$/u,
      "`main` in package.json must name a .cjs file (CommonJS) or an .mjs file (ES module), which the build writes"
    )
  );

/** Whether `main` names an ES module. */
export function isEsModuleEntry(main: string) {
  return main.endsWith(ES_MODULE_EXTENSION);
}

/**
 * The file in the installed copy that `dev` writes the loader to, for the manifest's `main`. Always CommonJS: the host
 * modules run as ES modules whatever `main` is, so a change of its format leaves the installed manifest as it is.
 */
export function loaderEntryOf(main: string) {
  return isEsModuleEntry(main) ? `${main.slice(0, -ES_MODULE_EXTENSION.length)}${COMMON_JS_EXTENSION}` : main;
}

/** The manifest's `browser`: the entry of the web extension host, a script the build writes. */
export const browserSchema = z
  .string()
  .check(z.regex(/.c?js$/u, "`browser` in package.json must name a .js or .cjs file, which the build writes"));

/** The suffix the web extension host puts on every entry that lacks it, before it fetches the file. */
const FETCHED_SUFFIX = ".js";

/**
 * The files to write the web extension host's bundle to, for the manifest's `browser`. The host runs only CommonJS:
 * under `"type": "module"` it takes `browser` for it only when it ends in `.cjs`, and then fetches `<browser>.js`,
 * which is written beside the file the manifest names.
 *
 * @throws {Error} When the host would refuse the entry as an ES module.
 */
export function webEntryFiles(folder: string) {
  const { browser, type } = readManifest({
    folder,
    schema: z.looseObject({
      browser: browserSchema,
      type: z.optional(z.string())
    })
  });
  const file = path.resolve(folder, browser);
  if (browser.endsWith(COMMON_JS_EXTENSION)) {
    return [file, `${file}${FETCHED_SUFFIX}`] as const;
  }

  if (type === "module") {
    throw new Error(
      '`browser` in package.json must name a .cjs file under `"type": "module"`: the web extension host takes a .js ' +
        "one for an ES module, which it cannot run"
    );
  }

  return [file] as const;
}

/** What {@link readManifest} reads. */
interface ManifestSource<Schema extends z.ZodType> {
  /** The extension folder. */
  folder: string;
  schema: Schema;
}

/** Reads the manifest in `folder` with `schema`. */
export function readManifest<Schema extends z.ZodType>({ folder, schema }: ManifestSource<Schema>) {
  return schema.parse(JSON.parse(readFileSync(path.join(folder, MANIFEST_FILE), "utf8")));
}
