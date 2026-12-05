// The loader the installed entry starts: its options, from their one definition, and the manifest's `main` it is
// written to. `vscode-dev` installs it, in Rust; the names it needs from here arrive in the dev task's answer
import * as z from "zod";

import type * as runner from "#runtime/native/options.cjs";
import { hostConfigFile, pagesOrigin } from "#shared/config.ts";
import type { ConfiguredExtension } from "#shared/config.ts";
import { mainSchema, readManifest } from "#shared/manifest/manifest.ts";
import { Binary, ensureServerBinary } from "#shared/native/native-binary.ts";
import { DEV_ORIGIN_GLOBAL, ENTRYPOINTS_FOLDER, HOST_SWAP_MESSAGE, PAGE_ENTRY } from "#shared/protocol.ts";
import { HOST_VITE_FOLDER } from "#shared/vite/own-vite.ts";

/** The loader's entry in the installed copy of an extension whose manifest names none. */
const THEME_ENTRY = "./vscode-svelte-dev.cjs";

/**
 * The installed entry's path, the manifest's `main`, and what it starts the loader with.
 *
 * @throws {Error} When a host Vite config is set, which the dev server cannot honour, when `main` names no .cjs file, or
 *   when the server cannot be built.
 */
export function loaderFor({ root, config }: ConfiguredExtension) {
  if (
    hostConfigFile({
      root,
      config
    }) !== false
  ) {
    throw new Error(
      "hostConfigFile: dev runs the host modules on vscode-hot, which runs no Vite plugins, aliases or define; " +
        "remove it (aliases belong in tsconfig.json paths). Only `build` reads it"
    );
  }

  // An extension of contributions alone, such as a theme, has no entry: the loader is it, so its contributions swap
  const { main = THEME_ENTRY } = readManifest({
    folder: root,
    schema: z.looseObject({ main: z.optional(mainSchema) })
  });
  return {
    main,
    options: {
      root,
      packageFolder: HOST_VITE_FOLDER,
      entrypointsFolder: ENTRYPOINTS_FOLDER,
      pageEntry: PAGE_ENTRY,
      serverBinary: ensureServerBinary(),
      relayBinary: ensureServerBinary({ name: Binary.RELAY }),
      rootAlias: config.rootAlias,
      swapMessage: HOST_SWAP_MESSAGE,
      originGlobal: DEV_ORIGIN_GLOBAL,
      // Set even with no page yet, so one added later is served without installing again
      origin: pagesOrigin(config)
    } satisfies runner.LoaderOptions
  };
}
