// `vscode-hot` for a web extension host: the server and protocol the desktop's loader speaks, answered here in Node,
// as a web worker can start no process
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { moduleRunnerTransform } from "vite";
import * as z from "zod/mini";

import type { ScopeService } from "#commands/web-dev/awaits.ts";
import { keepAttributes } from "#commands/web-dev/import-attributes.ts";
import type * as runner from "#runtime/native/options.ts";
import { startPluginSidecar } from "#runtime/native/plugins/link.ts";
import { ENTRY_FILE, entrySource, serverArguments } from "#runtime/native/server/server-command.ts";
import { createServerSession } from "#runtime/native/server/server-session.ts";

/** The flag with which `vscode-hot` resolves dependencies for a web worker. */
const WEB_FLAG = "--web";
const SIDECAR_SOURCE = fileURLToPath(import.meta.resolve("#runtime/native/plugins/sidecar.ts"));

/** What {@link startHot} works with. */
interface HotParts {
  options: runner.LoaderOptions;
  log: (message: string) => void;
  /** The edited modules of a command; resolves once they are applied. */
  onEdited: (ids: string[]) => Promise<void>;
  /** The server's settings are out of date, or it ended. */
  onOutdated: () => void;
  /** Rewrites where a module suspends. */
  scopes: ScopeService;
}

/** Starts the server; resolves once it serves. */
export async function startHot({ options, log, onEdited, onOutdated, scopes }: HotParts) {
  const root = realpathSync.native(options.root);
  const scratch = realpathSync.native(mkdtempSync(path.join(tmpdir(), "vscode-hot-web-")));
  const entry = path.join(scratch, ENTRY_FILE);
  writeFileSync(entry, entrySource(options.entrypointsFolder));
  const entryId = entry.replaceAll("\\", "/");
  const started = Promise.withResolvers<void>();
  const isCompilingScripts = options.pluginConfig !== undefined;
  const plugins = isCompilingScripts
    ? startPluginSidecar({
        root,
        entry: SIDECAR_SOURCE,
        packageFolder: options.packageFolder,
        configFile: options.pluginConfig,
        stubFolder: scratch,
        log,
        onReconfigured: onOutdated,
        // No module of a web extension host has an `import.meta.hot` to tell
        onHot() {}
      })
    : undefined;
  const session = createServerSession({
    binary: options.serverBinary,
    args: [
      ...serverArguments({
        options,
        root,
        entry,
        isCompilingScripts
      }),
      WEB_FLAG
    ],
    root,
    z,
    packageFolder: options.packageFolder,
    plugins,
    log,
    async onStart(id) {
      // Fetched, so the server learns what it imports
      await session.fetchCode(id);
      started.resolve();
    },
    async onCommand({ invalidated }) {
      await onEdited(invalidated.filter(id => id !== entryId));
    },
    onSettingsChanged: onOutdated,
    onLost: started.reject
  });

  async function close() {
    await session.close();
    await plugins?.close();
    rmSync(scratch, {
      recursive: true,
      force: true
    });
  }

  try {
    await started.promise;
  } catch (error) {
    await close();
    throw error;
  }

  return {
    /** A module's code as the body of the function the web runner makes of it. */
    async module(id: string) {
      const code = keepAttributes(await session.fetchCode(id));
      const transformed = await moduleRunnerTransform(code, null, id, code);
      if (!transformed) {
        throw new Error(`${id} could not be transformed`);
      }

      return scopes.keepScopeOverAwaits(transformed.code);
    },
    close
  };
}

/** A running server. */
export type Hot = Awaited<ReturnType<typeof startHot>>;
