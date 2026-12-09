// @ts-check
// Gives a host module its own `fetch`, as a constant of the module. `globalThis.fetch` answers with it only to the
// extension's code (`../tracked/process-handles.cjs`), as the extension host is shared with other extensions
"use strict";
const { usesBareName } = require("./bare-names.cjs");

/** The global by which each graph's modules reach their `fetch`. */
const FETCH_REGISTRY = "vscodeHotFetches";
/** The `fetch` of each graph in this process, by token. @returns {Map<string, typeof fetch>} */
function fetches() {
  const shared = Object(globalThis);
  shared[FETCH_REGISTRY] ??= new Map();
  return shared[FETCH_REGISTRY];
}

/**
 * What goes before a module's code, on its first line; nothing for one that does not use `fetch`.
 * @param {{ code: string, token: string }} parts
 */
function fetchPreamble({ code, token }) {
  const isWanted = usesBareName({
    code,
    name: "fetch"
  });
  return isWanted ? `const fetch=globalThis.${FETCH_REGISTRY}.get(${JSON.stringify(token)});` : "";
}

module.exports = {
  fetches,
  fetchPreamble
};
