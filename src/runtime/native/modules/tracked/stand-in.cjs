// @ts-check
// The source of a module that stands for an object the loader holds, such as `vscode` or a tracked builtin
"use strict";

/**
 * A module with an export per property of the object. Its default export is the object's own `default`, if it has one
 * that is not the object itself.
 * @param {{ expression: string, value: unknown }} stand `expression` answers the object where the module runs.
 */
function standInSource({ expression, value }) {
  const names = Object.getOwnPropertyNames(value).filter(name => name !== "default");
  const fallback = Object(value).default;
  const hasOwnDefault = fallback !== undefined && fallback !== value;
  return [
    `const api = ${expression};`,
    hasOwnDefault ? "export default api.default;" : "export default api;",
    ...names.flatMap((name, index) => [
      `const named${index} = api[${JSON.stringify(name)}];`,
      `export { named${index} as ${JSON.stringify(name)} };`
    ])
  ].join("\n");
}

module.exports = { standInSource };
