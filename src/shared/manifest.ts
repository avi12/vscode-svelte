import { readFileSync } from "node:fs";
import path from "node:path";

import * as zod from "zod";

/** The extension's manifest, in its folder. */
export const MANIFEST_FILE = "package.json";

/** VS Code loads a `.cjs` entry as CommonJS whatever the package's `type`; the loader and the host bundle are both. */
export const COMMON_JS_EXTENSION = ".cjs";

/** The manifest's `main`: the entry VS Code runs, which the loader replaces in development and the build writes. */
export const mainSchema = zod
  .string()
  .check(
    zod.endsWith(
      COMMON_JS_EXTENSION,
      "`main` in package.json must name a .cjs file, which the loader replaces and the build writes"
    )
  );

/** What {@link readManifest} reads. */
interface ManifestSource<Schema extends zod.ZodType> {
  /** The extension folder. */
  folder: string;
  schema: Schema;
}

/** Reads the manifest in `folder` with `schema`. */
export function readManifest<Schema extends zod.ZodType>({ folder, schema }: ManifestSource<Schema>) {
  return schema.parse(JSON.parse(readFileSync(path.join(folder, MANIFEST_FILE), "utf8")));
}
