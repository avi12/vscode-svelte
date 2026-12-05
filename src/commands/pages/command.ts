// How `dev` runs the webview pages' dev server, `vscode-web`, which swaps every change into the open pages
import path from "node:path";

import { rootAliases } from "#runtime/host/root-alias.cjs";
import { runnableCopy } from "#runtime/native/runnable-copy.cjs";
import type { ConfiguredExtension } from "#shared/config.ts";
import { entrypointsOf } from "#shared/entrypoints.ts";
import { Binary, ensureServerBinary } from "#shared/native/native-binary.ts";
import { PUBLIC_FOLDER } from "#shared/protocol.ts";

import { pageAliases } from "./vite-config.ts";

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

  const own = rootAliases({
    root,
    isEnabled: config.rootAlias
  });
  const aliases = [
    ...(await pageAliases({
      root,
      config,
      pages: folder
    })),
    ...own.map(({ find, replacement }) => [String(find), replacement] as const)
  ];
  return {
    // A copy, so `cargo` can build the next one while this one serves
    program: runnableCopy({ binary: ensureServerBinary({ name: Binary.PAGES }) }),
    arguments: [
      ["--root", root],
      ["--pages", folder],
      ["--port", String(config.port)],
      ["--public", path.join(root, PUBLIC_FOLDER)],
      ["--node", process.execPath],
      aliases.flatMap(([find, replacement]) => ["--alias", `${find}=${path.resolve(root, replacement)}`])
    ].flat(),
    port: config.port
  };
}
