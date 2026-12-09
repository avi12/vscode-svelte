// How `dev` runs the webview pages' dev server, `vscode-web`, which swaps every change into the open pages
import { existsSync } from "node:fs";
import path from "node:path";

import { loadDevSettings } from "#commands/vite-config.ts";
import { rootAliases } from "#runtime/host/root-alias.cjs";
import { runnableCopy } from "#runtime/native/runnable-copy.cjs";
import { pagesConfigFile } from "#shared/config.ts";
import type { ConfiguredExtension, DevConfig } from "#shared/config.ts";
import { entrypointsOf } from "#shared/entrypoints.ts";
import { sourceAliases, SourceSide } from "#shared/installed/source-packages.ts";
import { Binary, ensureServerBinary } from "#shared/native/native-binary.ts";
import { PUBLIC_FOLDER } from "#shared/protocol.ts";
import { importOwnVite } from "#shared/vite/own-vite.ts";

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

  const { aliases, defines } = await loadDevSettings({
    importVite: () => importOwnVite(root),
    root,
    file: pagesViteConfig({
      root,
      config,
      folder
    })
  });
  const own = rootAliases({
    root,
    isEnabled: config.rootAlias
  }).map(({ find, replacement }) => [String(find), path.resolve(root, replacement)] as const);
  const installed = sourceAliases({
    root,
    side: SourceSide.PAGES
  });
  return {
    // A copy, so `cargo` can build the next one while this one serves
    program: runnableCopy({ binary: ensureServerBinary({ name: Binary.PAGES }) }),
    arguments: [
      ["--root", root],
      ["--pages", folder],
      ["--port", String(config.port)],
      ["--public", path.join(root, PUBLIC_FOLDER)],
      ["--node", process.execPath],
      [...aliases, ...own, ...installed].flatMap(([find, replacement]) => ["--alias", `${find}=${replacement}`]),
      defines.flatMap(([name, value]) => ["--define", `${name}=${value}`]),
      remoteArguments(config.remote)
    ].flat(),
    env: {
      NODE_OPTIONS: withRuneHook(process.env["NODE_OPTIONS"])
    },
    port: config.port
  };
}

/** Node's options with the hook that has `vscode-web`'s compiler keep the state of rune modules. */
function withRuneHook(options: string | undefined) {
  const hook = new URL("runes/compiler-hook.mjs", import.meta.url).href;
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
