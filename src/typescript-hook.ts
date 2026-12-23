// A module hook for what Node refuses to load: `.ts` files under `node_modules`, which is where this package's own
// sources live once installed, and text imports, which a config file may use as an extension's modules do
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import type { LoadHook } from "node:module";
import { fileURLToPath } from "node:url";

const TYPESCRIPT_FILE = /\.[cm]?ts$/u;
const TEXT_TYPE = "text";

/** The module that a file becomes, or nothing when Node loads it itself. */
function sourceOf({ url, type }: { url: string; type: string | undefined }) {
  if (!url.startsWith("file:")) {
    return undefined;
  }

  if (type === TEXT_TYPE) {
    // The decoder takes the byte order mark off
    const text = new TextDecoder().decode(readFileSync(fileURLToPath(url)));
    return `export default ${JSON.stringify(text)};`;
  }

  return TYPESCRIPT_FILE.test(url) ? stripTypeScriptTypes(readFileSync(fileURLToPath(url), "utf8")) : undefined;
}

/**
 * Loads a `.ts` file as an ES module with its types stripped, and any file imported `with { type: "text" }` as its text;
 * leaves every other file to Node.
 */
export async function load(...[url, context, next]: Parameters<LoadHook>) {
  const source = sourceOf({
    url,
    type: context.importAttributes["type"]
  });
  if (source === undefined) {
    return next(url, context);
  }

  return {
    format: "module",
    source,
    shortCircuit: true
  };
}
