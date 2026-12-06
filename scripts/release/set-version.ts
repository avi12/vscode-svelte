// Gives the package and its optional platform packages one version, which the release takes from the tag:
// `node scripts/release/set-version.ts <version>`
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import * as z from "zod";

const MANIFEST = path.resolve(import.meta.dirname, "..", "..", "package.json");
const manifestSchema = z.looseObject({
  version: z.string(),
  optionalDependencies: z.record(z.string(), z.string())
});

const [version] = process.argv.slice(2);
if (version === undefined) {
  throw new Error("Usage: set-version.ts <version>");
}

const manifest = manifestSchema.parse(JSON.parse(readFileSync(MANIFEST, "utf8")));
manifest.version = version;
for (const name of Object.keys(manifest.optionalDependencies)) {
  manifest.optionalDependencies[name] = version;
}

writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
