// Adds the TypeScript server plugins to a VSIX. tsserver resolves them from `node_modules` of the extension folder,
// which `vsce package --no-dependencies` leaves out whatever `.vscodeignore` says
import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";

import { Binary, ensureServerBinary } from "#shared/native/native-binary.ts";
import { PluginFile } from "#shared/typescript-plugin.ts";

/** The folder of a VSIX that holds the extension's files. */
const EXTENSION_FOLDER = "extension";

/** The files of a built plugin's folder that ship, each followed by its name in a VSIX. */
function pluginFiles(entry: string) {
  const folder = path.dirname(entry);
  return [PluginFile.ENTRY, PluginFile.MANIFEST].flatMap(file => [
    path.join(folder, file),
    [EXTENSION_FOLDER, "node_modules", path.basename(folder), file].join("/")
  ]);
}

/** Rewrites `vsix` with the plugins built to `entries`, each its `index.js`, which `vscode-dev` does in Rust. */
export async function addPlugins({ vsix, entries }: { vsix: string; entries: readonly string[] }) {
  const binary = ensureServerBinary({
    name: Binary.DEV
  });
  await promisify(execFile)(binary, ["vsix", "add", vsix, ...entries.flatMap(pluginFiles)]);
}
