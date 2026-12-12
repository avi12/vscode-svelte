// Adds the TypeScript server plugins to a VSIX. tsserver resolves them from `node_modules` of the extension folder,
// which `vsce package --no-dependencies` leaves out whatever `.vscodeignore` says
import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { Binary, ensureServerBinary } from "#shared/native/native-binary.ts";

import { planPublication, PublishKind } from "./plan.ts";

/** Rewrites `vsix` with the files `vscode-dev plan` named, each followed by its name in a VSIX, which `vscode-dev` does in Rust. */
export async function addPluginFiles({ vsix, pluginArguments }: { vsix: string; pluginArguments: readonly string[] }) {
  const binary = ensureServerBinary({
    name: Binary.DEV
  });
  await promisify(execFile)(binary, ["vsix", "add", vsix, ...pluginArguments]);
}

/** Rewrites `vsix` with the plugins built to `entries`, each its `index.js`. */
export async function addPlugins({ vsix, entries }: { vsix: string; entries: readonly string[] }) {
  const plan = planPublication({
    kind: PublishKind.PACKAGE,
    root: process.cwd(),
    vsceArguments: [],
    plugins: entries
  });
  if (plan.mode === "package") {
    await addPluginFiles({
      vsix,
      pluginArguments: plan.pluginArguments
    });
  }
}
