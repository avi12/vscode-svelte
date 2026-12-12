// How `vscode-hot` is started for an extension, the same for either extension host

import { realpathSync } from "node:fs";
import path from "node:path";

import { HostTarget, MODULE_EXTENSIONS } from "#runtime/entrypoints/discover.ts";
import { ModuleFormat } from "#runtime/native/modules/evaluator/function-evaluator.ts";
import type { RunnerParts } from "#runtime/native/options.ts";

import { PROTOCOL_FLAG, PROTOCOL_VERSION, SETTINGS_CHANGED } from "./protocol.ts";

export const ENTRY_FILE = "entry.mjs";

/**
 * A module that imports every host entrypoint, so the server's graph holds them all, added and removed ones too.
 * @param folder - The entrypoints folder, relative to the extension folder.
 */
export function entrySource(folder: string) {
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

/** The command line that starts the server for one session. */
export function serverArguments({
  options,
  root,
  entry,
  isCompilingScripts,
  moduleFormat
}: {
  options: RunnerParts["options"];
  root: string;
  entry: string;
  isCompilingScripts: boolean;
  /** How the server writes modules; its own native modules when none is given. */
  moduleFormat?: ModuleFormat | undefined;
}) {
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
    moduleFormat === ModuleFormat.FUNCTION ? ["--module-format", "function"] : [],
    // The server watches the settings, and prints this line once they differ
    ["--settings-changed", SETTINGS_CHANGED]
  ].flat();
}
