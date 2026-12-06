// A module hook that strips the types of `.ts` files. Node refuses to do it for a package under `node_modules`, which
// is where this package's own sources live once installed
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { fileURLToPath } from "node:url";

const TYPESCRIPT_FILE = /\.[cm]?ts$/u;

/**
 * Loads a `.ts` file as an ES module with its types stripped; leaves every other file to Node.
 *
 * @param {string} url
 * @param {{ format?: string }} context
 * @param {(url: string, context: object) => Promise<object>} next
 */
export async function load(url, context, next) {
  const isFile = url.startsWith("file:") && TYPESCRIPT_FILE.test(url);
  if (!isFile) {
    return next(url, context);
  }

  return {
    format: "module",
    source: stripTypeScriptTypes(readFileSync(fileURLToPath(url), "utf8")),
    shortCircuit: true
  };
}
