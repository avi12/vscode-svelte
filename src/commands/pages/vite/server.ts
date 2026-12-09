// The pages' server for what `vscode-web` cannot compile: the extension's own Vite with its plugins, PostCSS and `css`
// options, made to swap without ever reloading a page. Speaks to `vscode-dev` as `vscode-web` does: it prints its
// origin once it listens, takes `public <path>` lines and ends with its input
import { createInterface } from "node:readline";

import { loadConfig } from "#commands/load-config.ts";
import { keptRunes } from "#commands/pages/runes/keep-runes.mjs";
import { pagesConfigFile, pagesOrigin } from "#shared/config.ts";
import { entrypointsOf } from "#shared/entrypoints.ts";
import { sourceAliases, SourceSide, viteSourceAliases } from "#shared/installed/source-packages.ts";
import { PAGE_ENTRY } from "#shared/protocol.ts";
import { importOwnVite } from "#shared/vite/own-vite.ts";
import { pagesViteOptions } from "#shared/vite/pages-vite.ts";

import { PUBLIC_EVENT, swapWithoutReload } from "./plugin.ts";

const PUBLIC_CHANGED = "public ";
/** The origins a page asks from, as `vscode-web` allows: a webview, and a browser on this machine. */
const ORIGINS = /^(?:vscode-webview:\/\/|http:\/\/(?:localhost|127\.0\.0\.1):)/u;

/** Vite's messages, on standard error: `vscode-dev` reads only the origin from standard output. */
function report(message: string) {
  console.error(message);
}

/** Starts the Vite server of the pages of the extension in `root`. */
export async function startVitePages(root: string) {
  const config = await loadConfig(root);
  const { folder, pages } = entrypointsOf(root);
  const vite = await importOwnVite(root);
  const options = pagesViteOptions({
    root,
    config
  });
  const entries = pages.map(page => `${page}/${PAGE_ENTRY}`);
  // A change of the dependencies starts the server anew, which brings the mirrors up to date
  const installed = sourceAliases({
    root,
    side: SourceSide.PAGES
  });
  const server = await vite.createServer({
    ...options,
    configFile: pagesConfigFile({
      root,
      config
    }),
    root: folder,
    mode: "development",
    customLogger: {
      ...vite.createLogger("warn"),
      info: report,
      warn: report,
      error: report
    },
    clearScreen: false,
    resolve: {
      ...options.resolve,
      alias: [...options.resolve.alias, ...viteSourceAliases(installed)],
      // As `vscode-web` does
      tsconfigPaths: true
    },
    // Found up front, so no dependency is found while a page runs
    optimizeDeps: {
      entries
    },
    server: {
      port: config.port,
      strictPort: true,
      // A webview would resolve a root-relative asset against its own origin
      origin: pagesOrigin(config),
      cors: {
        origin: ORIGINS
      },
      // The mirrors of installed sources lie outside the workspace
      fs: {
        allow: [vite.searchForWorkspaceRoot(root), ...installed.map(([, replacement]) => replacement)]
      }
    },
    plugins: [
      keptRunes(root),
      swapWithoutReload({
        root,
        folder,
        entries
      })
    ]
  });
  await server.listen();
  return {
    server,
    origin: pagesOrigin(config)
  };
}

/** Serves until standard input ends. */
export async function serveVitePages(root: string) {
  // Plugins write what they say to standard output, whose first line `vscode-dev` takes for the origin
  const answer = process.stdout.write.bind(process.stdout);
  process.stdout.write = process.stderr.write.bind(process.stderr);
  console.log = console.error;
  console.info = console.error;
  const { server, origin } = await startVitePages(root);
  answer(
    `${origin}
`
  );
  for await (const line of createInterface({ input: process.stdin })) {
    if (line.startsWith(PUBLIC_CHANGED)) {
      server.ws.send({
        type: "custom",
        event: PUBLIC_EVENT,
        data: line.slice(PUBLIC_CHANGED.length)
      });
    }
  }

  await server.close();
  process.exit();
}
