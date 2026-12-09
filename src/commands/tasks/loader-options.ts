// The loader the installed entry starts: its options, from their one definition, and the file it is written to, from
// the manifest's `main`. `vscode-dev` installs it, in Rust; the names it needs from here arrive in the dev task's answer
import * as z from "zod";

import { loadDevSettings } from "#commands/vite-config.ts";
import type * as runner from "#runtime/native/options.cjs";
import { hostConfigFile, pagesOrigin } from "#shared/config.ts";
import type { ConfiguredExtension } from "#shared/config.ts";
import { sourceAliases, SourceSide } from "#shared/installed/source-packages.ts";
import { loaderEntryOf, mainSchema, readManifest } from "#shared/manifest/manifest.ts";
import { Binary, ensureServerBinary } from "#shared/native/native-binary.ts";
import { DEV_ORIGIN_GLOBAL, ENTRYPOINTS_FOLDER, HOST_SWAP_MESSAGE, PAGE_ENTRY } from "#shared/protocol.ts";
import { HOST_VITE_FOLDER, importHostVite } from "#shared/vite/own-vite.ts";

/** The loader's entry in the installed copy of an extension whose manifest names none. */
const THEME_ENTRY = "./vscode-svelte-dev.cjs";

/**
 * The installed entry's path, from the manifest's `main`, and what it starts the loader with: the aliases and defines of
 * the host Vite config among them, evaluated here so the server gets plain data, and the config itself when it has
 * plugins.
 *
 * @throws {Error} When the host Vite config sets what the dev server cannot honour, when `main`
 *   names no .cjs or .mjs file, or when the server cannot be built.
 */
export async function loaderFor({ root, config }: ConfiguredExtension) {
  const file = hostConfigFile({
    root,
    config
  });
  const { aliases, defines, hasPlugins } = await loadDevSettings({
    importVite: importHostVite,
    root,
    file,
    isRunningPlugins: true
  });

  // An extension of contributions alone, such as a theme, has no entry: the loader is it, so its contributions swap
  const { main = THEME_ENTRY } = readManifest({
    folder: root,
    schema: z.looseObject({ main: z.optional(mainSchema) })
  });
  return {
    main: loaderEntryOf(main),
    options: {
      root,
      packageFolder: HOST_VITE_FOLDER,
      entrypointsFolder: ENTRYPOINTS_FOLDER,
      pageEntry: PAGE_ENTRY,
      serverBinary: ensureServerBinary(),
      relayBinary: ensureServerBinary({ name: Binary.RELAY }),
      rootAlias: config.rootAlias,
      // After the config's own, which win
      aliases: [
        ...aliases,
        ...sourceAliases({
          root,
          side: SourceSide.HOST
        })
      ],
      defines,
      ...(hasPlugins && file ? { pluginConfig: file } : {}),
      swapMessage: HOST_SWAP_MESSAGE,
      originGlobal: DEV_ORIGIN_GLOBAL,
      // Set even with no page yet, so one added later is served without installing again
      origin: pagesOrigin(config)
    } satisfies runner.LoaderOptions
  };
}
