// A TypeScript server plugin: a package of its own, which for `dev` is a shell that swaps the implementation beside it
import { existsSync, lstatSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { ModuleFormat } from "#commands/build/format.ts";
import { noTypeScriptPlugin, virtualPlugin } from "#commands/build/side/plugins.ts";
import { PLUGIN_MARKER, PluginFile, pluginManifest } from "#shared/typescript-plugin.ts";

import { buildFile, specifierOf } from "./file.ts";
import type { EntryBuild } from "./file.ts";

const PLUGIN_MODULE = fileURLToPath(new URL("../../../../shared/hot/typescript-plugin-module.ts", import.meta.url));
const PLUGIN_SHELL = fileURLToPath(new URL("../../../../shared/hot/typescript-plugin-shell.ts", import.meta.url));
const PLUGIN_ENTRY_ID = "virtual:vscode-svelte/typescript-plugin";
const SHELL_ENTRY_ID = "virtual:vscode-svelte/typescript-plugin-shell";

/** The plugin's folder, made only where a build made it: a dependency of that name is left alone. */
function claimPluginFolder({ root, entry }: EntryBuild) {
  const folder = path.join(root, path.posix.dirname(entry.output));
  const manifest = path.join(folder, PluginFile.MANIFEST);
  const isForeign =
    existsSync(folder) &&
    (lstatSync(folder).isSymbolicLink() ||
      !existsSync(manifest) ||
      Object(JSON.parse(readFileSync(manifest, "utf8")))[PLUGIN_MARKER] !== true);
  if (isForeign) {
    throw new Error(`${folder} is a package no build wrote: give ${entry.file} another name`);
  }

  mkdirSync(folder, { recursive: true });
  writeFileSync(manifest, pluginManifest(entry.name));
  return folder;
}

/** Builds the plugin's package, and for `dev` the shell that swaps it. */
export async function buildTypeScriptPlugin(build: EntryBuild) {
  const { entry, isDev, record } = build;
  const folder = claimPluginFolder(build);
  record.outputs.add(`${path.posix.dirname(entry.output)}/${PluginFile.MANIFEST}`);
  const source = [
    `import plugin from ${specifierOf(entry.file)};`,
    `import { pluginFactory } from ${specifierOf(PLUGIN_MODULE)};`,
    "export default pluginFactory(plugin);",
    ""
  ].join("\n");
  await buildFile({
    ...build,
    input: PLUGIN_ENTRY_ID,
    fileName: isDev ? PluginFile.IMPLEMENTATION : PluginFile.ENTRY,
    format: ModuleFormat.CJS,
    isModuleDefault: true,
    plugins: [noTypeScriptPlugin(entry.file), virtualPlugin(new Map([[PLUGIN_ENTRY_ID, source]]))]
  });

  if (!isDev) {
    rmSync(path.join(folder, PluginFile.IMPLEMENTATION), { force: true });
    return;
  }

  const shell = [
    `import { hotPluginFactory } from ${specifierOf(PLUGIN_SHELL)};`,
    `export default hotPluginFactory(__dirname + "/${PluginFile.IMPLEMENTATION}");`,
    ""
  ].join("\n");
  await buildFile({
    ...build,
    input: SHELL_ENTRY_ID,
    fileName: PluginFile.ENTRY,
    format: ModuleFormat.CJS,
    isModuleDefault: true,
    plugins: [virtualPlugin(new Map([[SHELL_ENTRY_ID, shell]]))]
  });
}
