// How `dev` runs the webview pages' dev server, `vscode-web`, which swaps every change into the open pages and has the
// pages' Vite config run its plugins through the transform
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { PAGES_SETTINGS } from "#commands/pages/transform/settings.ts";
import { loadDevSettings } from "#commands/vite-config.ts";
import { rootAliases } from "#runtime/host/root-alias.ts";
import { runnableCopy } from "#runtime/native/runnable-copy.ts";
import { pagesConfigFile } from "#shared/config.ts";
import type { ConfiguredExtension, DevConfig } from "#shared/config.ts";
import { entrypointsOf } from "#shared/entrypoints.ts";
import { Binary, ensureServerBinary } from "#shared/native/native-binary.ts";
import { PUBLIC_FOLDER } from "#shared/protocol.ts";
import { HOST_VITE_FOLDER, importOwnVite } from "#shared/vite/own-vite.ts";

/** The scripts that go through the transform: it bundles the workers they start, and runs the config's plugins. */
const SCRIPT_SUFFIXES = [".ts", ".mts", ".js", ".mjs"];
/** The one that only a plugin has something to do with. */
const PLUGIN_SUFFIX = ".tsx";
/** The Vite config files, in the order Vite looks for them in a root. */
const CONFIG_NAMES = ["vite.config.ts", "vite.config.js", "vite.config.mts", "vite.config.mjs"];

/** The pages' own Vite config: the configured one, or else the one Vite finds in their folder. */
function pagesViteConfig({ root, config, folder }: ConfiguredExtension & { folder: string }) {
  const configured = pagesConfigFile({
    root,
    config
  });
  return typeof configured === "string"
    ? configured
    : CONFIG_NAMES.map(name => path.join(folder, name)).find(name => existsSync(name));
}

/**
 * The pages' server's program and arguments for the extension as it is now, or `null` when it has no page.
 *
 * @throws {Error} For settings the server cannot honour, so a running server stays.
 */
export async function pagesCommand({ root, config }: ConfiguredExtension) {
  const { folder, pages } = entrypointsOf(root);
  if (pages.length === 0) {
    return null;
  }

  const file = pagesViteConfig({
    root,
    config,
    folder
  });
  const { aliases, defines, hasPlugins } = await loadDevSettings({
    importVite: () => importOwnVite(root),
    root,
    file,
    isPages: true
  });
  const own = rootAliases({
    root,
    isEnabled: config.rootAlias
  }).map(({ find, replacement }) => [String(find), path.resolve(root, replacement)] as const);
  return {
    // A copy, so `cargo` can build the next one while this one serves
    program: runnableCopy({ binary: ensureServerBinary({ name: Binary.PAGES }) }),
    arguments: [
      ["--root", root],
      ["--pages", folder],
      ["--port", String(config.dev.server.port)],
      ["--public", path.join(root, PUBLIC_FOLDER)],
      ["--node", process.execPath],
      ["--transform", fileURLToPath(new URL("transform/hook.ts", import.meta.url))],
      [...SCRIPT_SUFFIXES, ...(hasPlugins ? [PLUGIN_SUFFIX] : [])].flatMap(suffix => ["--compile", suffix]),
      [...aliases, ...own].flatMap(([find, replacement]) => ["--alias", `${find}=${replacement}`]),
      defines.flatMap(([name, value]) => ["--define", `${name}=${value}`]),
      remoteArguments(config.remote)
    ].flat(),
    env: {
      NODE_OPTIONS: withRuneHook(process.env["NODE_OPTIONS"]),
      [PAGES_SETTINGS]: JSON.stringify({
        root,
        folder,
        packageFolder: HOST_VITE_FOLDER,
        configFile: file,
        hasPlugins,
        defines: Object.fromEntries(defines),
        polyfills: config.polyfills,
        isRootAliased: config.rootAlias
      })
    },
    port: config.dev.server.port
  };
}

/** Node's options with the hook that has `vscode-web`'s compiler keep the state of rune modules. */
function withRuneHook(options: string | undefined) {
  const hook = new URL("runes/compiler-hook.ts", import.meta.url).href;
  return [options, `--import=${hook}`].filter(Boolean).join(" ");
}

/** The flags that open the pages' server to other machines, or none while it stays on the loopback. */
function remoteArguments(remote: DevConfig["remote"]) {
  if (remote === undefined) {
    return [];
  }

  return [
    "--remote",
    ...(remote.bind === undefined ? [] : ["--bind", remote.bind]),
    ...(remote.token === undefined ? [] : ["--token", remote.token])
  ];
}
