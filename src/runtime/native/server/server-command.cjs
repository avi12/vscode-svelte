// @ts-check
// How `vscode-hot` is started for an extension, the same for either extension host
"use strict";
const { realpathSync } = require("node:fs");
const path = require("node:path");
const { HostTarget, MODULE_EXTENSIONS } = require("../../entrypoints/discover.cjs");
const { PROTOCOL_FLAG, PROTOCOL_VERSION, SETTINGS_CHANGED } = require("./protocol.cjs");

/** @typedef {import("../options.cjs").RunnerParts} RunnerParts */

const ENTRY_FILE = "entry.mjs";

/**
 * A module that imports every host entrypoint, so the server's graph holds them all, added and removed ones too.
 * @param {string} folder The entrypoints folder, relative to the extension folder.
 */
function entrySource(folder) {
  const shared = MODULE_EXTENSIONS.flatMap(extension => [
    `/${folder}/*${extension}`,
    `!/${folder}/*.*${extension}`,
    `/${folder}/*/index${extension}`
  ]);
  // A glob of their own, as the exclusion of the other dot names would take them too
  const limited = Object.values(HostTarget).flatMap(target =>
    MODULE_EXTENSIONS.flatMap(extension => [
      `/${folder}/*.${target}${extension}`,
      `/${folder}/*/index.${target}${extension}`
    ])
  );
  return `export const entrypoints = import.meta.glob(${JSON.stringify(shared)});
export const limited = import.meta.glob(${JSON.stringify(limited)});
`;
}

/** @param {{ options: RunnerParts["options"], root: string, entry: string, isCompilingScripts: boolean }} parts */
function serverArguments({ options, root, entry, isCompilingScripts }) {
  const framework = realpathSync.native(path.join(options.packageFolder, "src"));
  // A linked vscode-svelte outside the extension folder is watched too
  const isOutside = path.relative(root, framework).startsWith("..");
  const isInstalled = framework.split(path.sep).includes("node_modules");
  return [
    // First, so a binary too old to know it says so
    [PROTOCOL_FLAG, String(PROTOCOL_VERSION)],
    ["--root", root],
    ["--entry", entry],
    (options.aliases ?? []).flatMap(([find, replacement]) => ["--alias", `${find}=${replacement}`]),
    options.rootAlias ? ["--alias", `@=${root}`] : [],
    // An entry written before these existed has none
    (options.defines ?? []).flatMap(([name, value]) => ["--define", `${name}=${value}`]),
    isOutside && !isInstalled ? ["--framework", framework] : [],
    isCompilingScripts ? ["--compile-scripts"] : [],
    // The server watches the settings, and prints this line once they differ
    ["--settings-changed", SETTINGS_CHANGED]
  ].flat();
}

module.exports = {
  ENTRY_FILE,
  entrySource,
  serverArguments
};
