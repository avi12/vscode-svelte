// @ts-check
// Gives a host module its own `fetch`, as a constant of the module. `globalThis.fetch` stays as it is: the extension
// host is shared with other extensions
"use strict";

/** The global by which each graph's modules reach their `fetch`. */
const FETCH_REGISTRY = "vscodeHotFetches";
/** A use of the bare name: not a property of something. */
const USES_FETCH = /(?<![\w$.])fetch(?![\w$])/u;
/**
 * Whether a module binds the name itself, which a second constant would make a syntax error. A false positive only
 * leaves that module on Node's own `fetch`.
 */
const DECLARES_FETCH = [
  /\bimport\s[^;'"]*(?<![\w$.])fetch(?![\w$])[^;'"]*\sfrom\b/u,
  /\b(?:const|let|var|class|function)(?:\s*\*\s*|\s+)fetch(?![\w$])/u,
  /\b(?:const|let|var)\s*[{[][^=;]*(?<![\w$.])fetch(?![\w$])[^=;]*[}\]]\s*=/u,
  /,\s*fetch\s*=(?![=>])/u
];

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
  const isWanted = USES_FETCH.test(code) && !DECLARES_FETCH.some(declaration => declaration.test(code));
  return isWanted ? `const fetch=globalThis.${FETCH_REGISTRY}.get(${JSON.stringify(token)});` : "";
}

module.exports = {
  fetches,
  fetchPreamble
};
