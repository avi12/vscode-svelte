// The `dev` command: serves the pages, and keeps the installed copy of the extension up to date, swapping each change in.
// It never reloads a window or restarts the extension host: what VS Code cannot take live waits for the user's reload
import { existsSync, readFileSync, watch, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { CONFIG_FILE, pagesConfigFile, pagesOrigin } from "#shared/config.ts";
import type { ConfiguredExtension, DevConfig } from "#shared/config.ts";
import { entrypointsOf } from "#shared/entrypoints.ts";
import { importOwnVite } from "#shared/own-vite.ts";
import { devReloadPlugin, pagesViteOptions, remountPlugin } from "#shared/pages-vite.ts";
import { PAGE_ENTRY, SIGNAL, SIGNAL_FILE } from "#shared/protocol.ts";

import { installLoader } from "./install.ts";

/** The lockfiles of the package managers, whose change means the installed dependencies changed. */
const LOCKFILES = new Set(["bun.lock", "bun.lockb", "package-lock.json", "pnpm-lock.yaml", "yarn.lock"]);
/** Folders whose changes are no change of the extension's sources. */
const IGNORED_FOLDERS = new Set([".git", "node_modules"]);
/** How long changes are gathered before they are applied: a save or an install writes several times. */
const SETTLE_MILLISECONDS = 400;
/** This package's loader, which the installed extension runs a copy of. */
const RUNTIME_SOURCE = fileURLToPath(new URL("../runtime/", import.meta.url));

/** What `dev` works on. */
export interface DevOptions {
  /** The extension folder. */
  root: string;
  /** The folder of the installed extensions. */
  extensionsDir: string;
  /** Reads the configuration as it is now. */
  loadConfig(): Promise<DevConfig>;
}

/** The nearest folder at or above `folder` with a lockfile, such as a workspace's root. */
function lockfileFolder(folder: string) {
  let current = folder;
  while (![...LOCKFILES].some(name => existsSync(path.join(current, name)))) {
    const parent = path.dirname(current);
    if (parent === current) {
      return undefined;
    }

    current = parent;
  }
  return current;
}

/** Serves the pages, when there are any. */
/**
 * A linked vscode-svelte lies outside the extension's workspace, and pages import its development client: its folder
 * joins what Vite already serves.
 */
const serveOwnFiles = {
  name: "vscode-svelte:serve-own-files",
  // Outside the root, so not watched by itself: without this the server goes on serving an earlier version
  configureServer(server: { watcher: { add(folder: string): unknown } }) {
    server.watcher.add(fileURLToPath(new URL("..", import.meta.url)));
  },
  configResolved(config: {
    server: {
      fs: { allow: string[] };
    };
  }) {
    // Vite compares forward slashes, without a trailing one
    const folder = path.resolve(fileURLToPath(new URL("../..", import.meta.url)));
    config.server.fs.allow.push(folder.replaceAll(path.sep, "/"));
  }
};

async function servePages({ root, config }: ConfiguredExtension) {
  const { folder, pages } = entrypointsOf(root);
  if (pages.length === 0) {
    return undefined;
  }

  const vite = await importOwnVite(root);
  const server = await vite.createServer({
    ...pagesViteOptions({
      root,
      config
    }),
    configFile: pagesConfigFile({
      root,
      config
    }),
    root: folder,
    // Every page's dependencies are optimized at the start: one found later would call for a full reload
    optimizeDeps: {
      entries: [`*/${PAGE_ENTRY}`]
    },
    plugins: [devReloadPlugin(), remountPlugin(), serveOwnFiles],
    server: {
      port: config.port,
      strictPort: true,
      origin: pagesOrigin(config),
      cors: true,
      hmr: {
        protocol: "ws",
        host: "localhost",
        clientPort: config.port
      }
    }
  });
  // Vite and its plugins restart the server for a changed configuration, which would cut every open page off from it
  server.restart = () => {
    console.log("Pending until you start dev again: the changed configuration of the pages' server");
    return Promise.resolve();
  };
  await server.listen();
  server.printUrls();
  return server;
}

function report(error: unknown) {
  console.error(error instanceof Error ? error.message : error);
}

/** Develops the extension until the process ends. */
export async function develop({ root, extensionsDir, loadConfig }: DevOptions) {
  let config = await loadConfig();
  let server = await servePages({
    root,
    config
  });

  /** Brings the installed copy up to date; says what waits for a reload the user chooses. */
  function sync({ isDependencyChange }: { isDependencyChange: boolean }) {
    const { entry, isManifestChanged, isLoaderChanged } = installLoader({
      root,
      extensionsDir,
      config
    });
    if (isDependencyChange) {
      writeFileSync(path.join(path.dirname(entry), SIGNAL_FILE), `${SIGNAL.RECONFIGURE} ${Date.now()}`);
    }

    if (isManifestChanged) {
      console.log("Pending until you reload the window: the changed manifest and contributed files");
    }

    if (isLoaderChanged) {
      console.log("Pending until you reload the window: the changed loader");
    }
  }

  const lockfiles = lockfileFolder(root);
  const lockfilePaths = [...new Set([root, lockfiles ?? root])].flatMap(folder =>
    [...LOCKFILES].map(name => path.join(folder, name))
  );

  function readLockfiles() {
    return lockfilePaths
      .map(file => (existsSync(file) ? readFileSync(file, "base64") : ""))
      .join(String.fromCharCode(0));
  }

  let dependencies = readLockfiles();

  function readConfig() {
    const file = path.join(root, CONFIG_FILE);
    return existsSync(file) ? readFileSync(file, "utf8") : "";
  }

  let configText = readConfig();

  let timer: NodeJS.Timeout | undefined;
  let queue = Promise.resolve();

  async function apply() {
    // A tool that only opens a lockfile reports a change too, so its contents decide
    const installed = readLockfiles();
    const isDependencyChange = installed !== dependencies;
    dependencies = installed;
    // Windows reports a change for a file a tool only read, so again the contents decide
    const text = readConfig();
    const isConfigChange = text !== configText;
    configText = text;

    if (isConfigChange) {
      config = await loadConfig();

      // The running server keeps its settings: closing it would cut every open page off
      if (server !== undefined) {
        console.log("Pending until you start dev again: the settings of the pages' server");
      }
    }

    const isFirstPage = server === undefined && entrypointsOf(root).pages.length > 0;
    if (isFirstPage) {
      server = await servePages({
        root,
        config
      });
    }

    sync({ isDependencyChange });
  }

  function record() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      queue = queue.then(apply).catch(report);
    }, SETTLE_MILLISECONDS);
  }

  watch(root, { recursive: true }, (_event, name) => {
    const isSource = name !== null && !name.split(path.sep).some(part => IGNORED_FOLDERS.has(part));
    if (isSource) {
      record();
    }
  });

  if (lockfiles !== undefined && lockfiles !== root) {
    watch(lockfiles, (_event, name) => {
      if (name !== null && LOCKFILES.has(name)) {
        record();
      }
    });
  }

  watch(RUNTIME_SOURCE, { recursive: true }, record);
  try {
    sync({ isDependencyChange: false });
  } catch (error) {
    // Such as an extension not installed yet; the next change tries again
    report(error);
  }
}
