// @ts-check
// How Node resolves and loads one graph's module versions and the modules that stand for what the loader holds
"use strict";
const path = require("node:path");
const { fileURLToPath } = require("node:url");
const { VSCODE_SPECIFIER } = require("../options.cjs");
const { standInSource } = require("./tracked/stand-in.cjs");

/** The server's mark of a dependency, followed by its file URL. */
const EXTERNAL_PREFIX = "external:";

/**
 * @typedef {object} HookParts
 * @property {string} ownMark What the URLs of this graph's versions hold.
 * @property {string} apiUrl The URL of the module that stands for `vscode`.
 * @property {string} apiExpression Answers the API where that module runs.
 * @property {unknown} api The object that module exports the properties of.
 * @property {((file: string) => boolean) | undefined} isDependency Whether a file is of the extension's dependencies,
 *   whose `import` of `vscode` is answered too.
 * @property {ReturnType<typeof import("./tracked/handle-registry.cjs").handleRegistry> | undefined} tracked The stand-ins of the builtins whose handles are noted.
 * @property {(id: string) => { url: string } | undefined} currentVersionOf The version an import of an id gets now.
 * @property {Map<string, string>} unloaded The source of each version Node has not loaded, by URL.
 */

/** @param {HookParts} parts @returns {import("node:module").RegisterHooksOptions} */
function graphHooks(parts) {
  const { ownMark, apiUrl, apiExpression, api, isDependency, tracked, currentVersionOf, unloaded } = parts;
  /** @param {string | undefined} url */
  function isDependencyUrl(url) {
    return url?.startsWith("file:") === true && isDependency?.(fileURLToPath(url)) === true;
  }

  /** @type {import("node:module").RegisterHooksOptions} */
  return {
    // Everything that is not this graph's goes on to the other hooks untouched: the extension host is shared
    resolve(specifier, context, nextResolve) {
      const isOwnParent = context.parentURL?.includes(ownMark) ?? false;
      const isOwnUrl = specifier.includes(ownMark);
      if (isOwnUrl) {
        return {
          url: specifier,
          shortCircuit: true
        };
      }

      const isApiImport = specifier === VSCODE_SPECIFIER && (isOwnParent || isDependencyUrl(context.parentURL));
      if (isApiImport) {
        return {
          url: apiUrl,
          shortCircuit: true
        };
      }

      if (!isOwnParent) {
        return nextResolve(specifier, context);
      }

      const standIn = tracked?.resolve(specifier);
      if (standIn) {
        return {
          url: standIn,
          shortCircuit: true
        };
      }

      if (specifier.startsWith(EXTERNAL_PREFIX)) {
        return {
          url: specifier.slice(EXTERNAL_PREFIX.length),
          shortCircuit: true
        };
      }

      const version = currentVersionOf(specifier);
      if (version) {
        return {
          url: version.url,
          shortCircuit: true
        };
      }

      if (path.isAbsolute(specifier)) {
        throw new Error(`${specifier} could not be built; the log above says why`);
      }

      return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      if (url === apiUrl) {
        return {
          format: "module",
          source: standInSource({
            expression: apiExpression,
            value: api
          }),
          shortCircuit: true
        };
      }

      const standIn = tracked?.standInOf(url);
      if (standIn) {
        return {
          format: "module",
          source: standInSource(standIn),
          shortCircuit: true
        };
      }

      if (!url.includes(ownMark)) {
        return nextLoad(url, context);
      }

      const source = unloaded.get(url);
      if (source === undefined) {
        throw new Error(`No code for ${url}`);
      }

      unloaded.delete(url);
      return {
        format: "module",
        source,
        shortCircuit: true
      };
    }
  };
}

module.exports = { graphHooks };
