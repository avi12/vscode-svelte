// @ts-check
// What the server leaves to its host: the files that are no script. For host modules that is JSON
"use strict";
const path = require("node:path");

const JSON_EXTENSION = ".json";
const IDENTIFIER = /^[A-Za-z_$][\w$]*$/u;

/**
 * The ESM an import of a file runs: a JSON file's value as the default export, and a named export per key that can
 * be one.
 * @param {{ id: string, source: string }} file
 * @returns {string}
 */
function compileModule({ id, source }) {
  if (path.posix.extname(id) !== JSON_EXTENSION) {
    throw new Error(`${id} cannot be imported by a host module: only scripts, JSON, ?raw and ?url can`);
  }

  /** @type {unknown} */
  const value = JSON.parse(source);
  const keys = typeof value === "object" && value !== null && !Array.isArray(value) ? Object.keys(value) : [];
  const named = keys.flatMap((key, index) =>
    key !== "default" && IDENTIFIER.test(key)
      ? [`const named${index} = data[${JSON.stringify(key)}];`, `export { named${index} as ${JSON.stringify(key)} };`]
      : []
  );
  return [`const data = ${JSON.stringify(value)};`, "export default data;", ...named].join("\n");
}

module.exports = { compileModule };
