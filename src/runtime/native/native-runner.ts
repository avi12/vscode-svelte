// The shared Rust core as the host modules' loader: `vscode-hot` watches, strips types and says what an edit
// invalidates, and Node runs the modules

import { randomUUID } from "node:crypto";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";

import type * as esModuleLexerTypes from "es-module-lexer";

import { importFromFolder } from "#runtime/host/import-from-folder.ts";
import { describeError } from "#runtime/host/log.ts";
import { ModuleFormat, moduleFormatOfEnvironment } from "#runtime/native/modules/evaluator/function-evaluator.ts";
import { functionImportsOf } from "#runtime/native/modules/evaluator/function-imports.ts";
import { RetainedLimit, retainedVersions } from "#runtime/native/modules/retained.ts";
import { createDataInputs } from "#runtime/native/modules/tracked/data-inputs.ts";
import { dependencyFiles } from "#runtime/require-hook.ts";

import { createHotContexts } from "./modules/hot-context.ts";
import { createModuleGraph } from "./modules/module-graph.ts";
import type { RunnerParts } from "./options.ts";
import { startPluginSidecar } from "./plugins/link.ts";
import { MESSAGE } from "./server/protocol.ts";
import type { Zod } from "./server/protocol.ts";
import { ENTRY_FILE, entrySource, serverArguments } from "./server/server-command.ts";
import { createServerSession } from "./server/server-session.ts";
import type { Command } from "./server/server-session.ts";

const TOKEN_LENGTH = 8;

/** Starts `vscode-hot` for the extension, and a runner of what it serves. */
export async function createNativeRunner(parts: RunnerParts) {
  const { options, api, fetch: ownFetch, handles, log, onEdited, onReconfigured } = parts;

  const z: Zod = await importFromFolder({
    specifier: "zod/mini",
    folder: options.packageFolder
  });

  const lexer: typeof esModuleLexerTypes = await importFromFolder({
    specifier: "es-module-lexer",
    folder: options.packageFolder
  });
  await lexer.init;
  const root = realpathSync.native(options.root);
  const scratch = realpathSync.native(mkdtempSync(path.join(tmpdir(), "vscode-hot-")));
  const entry = path.join(scratch, ENTRY_FILE);
  writeFileSync(entry, entrySource(options.entrypointsFolder));

  const started: PromiseWithResolvers<void> = Promise.withResolvers();

  const moduleFormat = moduleFormatOfEnvironment(process.env);

  function fetchCode(id: string) {
    return session.fetchCode(id);
  }

  /** The specifiers of a module's imports, those of `import()` or all the others. */
  function specifiers(isDynamic: boolean) {
    // The function format has no `import` statements left for the lexer to see
    if (moduleFormat === ModuleFormat.FUNCTION) {
      return (code: string) =>
        functionImportsOf({
          code,
          isDynamic
        });
    }

    return (code: string) =>
      lexer.parse(code)[0].flatMap(({ type, specifier }) => {
        const isWanted = (type === "dynamic") === isDynamic;
        return specifier && isWanted ? [specifier] : [];
      });
  }

  const hot = createHotContexts({
    accepts: accepted => session.accepts(accepted),
    invalidate: id => session.invalidate(id),
    send: payload => plugins?.send(payload)
  });
  const retained = retainedVersions({
    limits: RetainedLimit,
    warn: log
  });
  // The server names a module by its real path; the code that read the file by the installed folder it runs from
  function idOfFile(file: string) {
    return path.join(root, path.relative(options.root, file)).replaceAll("\\", "/");
  }
  const dataInputs = createDataInputs({
    onChanged(files) {
      // The modules read it again when they run again
      for (const file of files) {
        dataInputs.forget(file);
      }

      onEdited(files.map(idOfFile)).catch((error: unknown) => log(`Could not apply an edit: ${describeError(error)}`));
    }
  });
  const graph = createModuleGraph({
    hot,
    onRead: dataInputs.read,
    onMigrated({ id, name, migrated, kept }) {
      const note = kept > 0 ? `; ${kept} hold #private members and keep the old class` : "";
      log(
        `Class ${name} (${id}): ${migrated} live instance${migrated === 1 ? "" : "s"} moved to the new version${note}`
      );
    },
    onLoaded: retained.loaded,
    format: moduleFormat,
    fetchCode,
    staticOf: specifiers(false),
    dynamicOf: specifiers(true),
    // The server names real paths; the extension knows its files by the folder it was installed from
    fileOf(id) {
      const relative = path.relative(root, id);
      return relative.startsWith("..") ? path.resolve(id) : path.join(options.root, relative);
    },
    api,
    isDependency: dependencyFiles(options.root),
    fetch: ownFetch,
    handles,
    // Where the webviews are served: a constant of each module, as one global would serve every extension
    preamble: `const ${options.originGlobal}=${JSON.stringify(options.origin)};`,
    token: randomUUID().slice(0, TOKEN_LENGTH)
  });
  const hooks = registerHooks(graph.hooks);
  // Only a config with plugins pays for them. Fixed for this runner: the server is started with it
  const isCompilingScripts = options.pluginConfig !== undefined;
  const plugins = isCompilingScripts
    ? startPluginSidecar({
        root,
        packageFolder: options.packageFolder,
        configFile: options.pluginConfig,
        stubFolder: scratch,
        log,
        onReconfigured,
        onHot: hot.emit
      })
    : undefined;

  /** Hands the edited modules to the swapper; the server holds further changes until they are applied. */
  async function apply(command: Command) {
    const entryId = entry.replaceAll("\\", "/");
    graph.supply(command.modules.filter(({ id }) => id !== entryId));
    const isAccepted = command.type === MESSAGE.UPDATE && command.boundaries.length > 0;
    if (isAccepted) {
      try {
        await graph.accept(command);
        graph.discardSupplied();
        return;
      } catch (error) {
        // Whoever imports it starts anew instead
        log(`Could not apply an accepted update: ${describeError(error)}`);
      }
    }

    // The entry alone changes when an entrypoint was added or removed, which the swapper reads from the folder
    await onEdited(command.invalidated.filter(id => id !== entryId));
    graph.discardSupplied();
  }

  const session = createServerSession({
    binary: options.serverBinary,
    args: serverArguments({
      options,
      root,
      entry,
      isCompilingScripts,
      moduleFormat
    }),
    root,
    z,
    packageFolder: options.packageFolder,
    plugins,
    log,
    // Fetched, so the server learns what it imports; never run, so a broken entrypoint fails alone
    async onStart(entryId) {
      await fetchCode(entryId);
      started.resolve();
    },
    onCommand: apply,
    onSettingsChanged: onReconfigured,
    onLost: started.reject
  });

  async function close() {
    dataInputs.close();
    hooks.deregister();
    graph.close();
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
    server: {
      close
    },
    runner: {
      evaluatedModules: graph.evaluatedModules,
      import: (file: string) => graph.load(realpathSync.native(file).replaceAll("\\", "/")),
      settle: graph.settle,
      close: () => Promise.resolve()
    }
  };
}
