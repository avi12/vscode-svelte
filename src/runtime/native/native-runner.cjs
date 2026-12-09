// @ts-check
// The shared Rust core as the host modules' loader: `vscode-hot` watches, strips types and says what an edit
// invalidates, and Node runs the modules
"use strict";
const { randomUUID } = require("node:crypto");
const { mkdtempSync, realpathSync, rmSync, writeFileSync } = require("node:fs");
const { registerHooks } = require("node:module");
const { tmpdir } = require("node:os");
const path = require("node:path");
const { importFromFolder } = require("../host/import-from-folder.cjs");
const { dependencyFiles } = require("../require-hook.cjs");
const { createHotContexts } = require("./modules/hot-context.cjs");
const { createModuleGraph } = require("./modules/module-graph.cjs");
const { startPluginSidecar } = require("./plugins/link.cjs");
const { hasQueriedImport, hasQueriedImports } = require("./plugins/queried-imports.cjs");
const { ENTRY_FILE, entrySource, serverArguments } = require("./server/server-command.cjs");
const { MESSAGE } = require("./server/protocol.cjs");
const { createServerSession } = require("./server/server-session.cjs");

const TOKEN_LENGTH = 8;

/** @typedef {import("./options.cjs").RunnerParts} RunnerParts */

/**
 * Starts `vscode-hot` for the extension, and a runner of what it serves.
 * @param {RunnerParts} parts
 */
async function createNativeRunner(parts) {
  const { options, api, fetch: ownFetch, handles, log, onEdited, onReconfigured } = parts;
  /** @type {import("./server/protocol.cjs").Zod} */
  const z = await importFromFolder({
    specifier: "zod/mini",
    folder: options.packageFolder
  });
  /** @type {typeof import("es-module-lexer")} */
  const lexer = await importFromFolder({
    specifier: "es-module-lexer",
    folder: options.packageFolder
  });
  await lexer.init;
  const root = realpathSync.native(options.root);
  const scratch = realpathSync.native(mkdtempSync(path.join(tmpdir(), "vscode-hot-")));
  const entry = path.join(scratch, ENTRY_FILE);
  writeFileSync(entry, entrySource(options.entrypointsFolder));

  /** @type {PromiseWithResolvers<void>} */
  const started = Promise.withResolvers();
  /** @param {string} id */
  function fetchCode(id) {
    return session.fetchCode(id);
  }

  /**
   * The specifiers of a module's imports, those of `import()` or all the others.
   * @param {boolean} isDynamic
   */
  function specifiers(isDynamic) {
    return (/** @type {string} */ code) =>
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
  const graph = createModuleGraph({
    hot,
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
  // Only a config with plugins, or an import only the host can answer, pays for them
  // Fixed for this runner: the server is started with it
  const isCompilingScripts = options.pluginConfig !== undefined || hasQueriedImports(root);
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
  async function apply(/** @type {import("./server/server-session.cjs").Command} */ command) {
    // Such an import arrived: this server has already dropped its query, so a fresh runner takes over
    const isCompilerNeeded = !isCompilingScripts && command.invalidated.some(hasQueriedImport);
    if (isCompilerNeeded) {
      // Not awaited: replacing this runner waits for the command to end
      onReconfigured();
      return;
    }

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
        log(`Could not apply an accepted update: ${Object(error).stack ?? error}`);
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
      isCompilingScripts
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
      /** @param {string} file */
      import: file => graph.load(realpathSync.native(file).replaceAll("\\", "/")),
      close: () => Promise.resolve()
    }
  };
}

module.exports = { createNativeRunner };
