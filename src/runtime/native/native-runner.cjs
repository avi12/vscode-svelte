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
const { compileModule } = require("./compile.cjs");
const { createModuleGraph } = require("./module-graph.cjs");
const { startPluginSidecar } = require("./plugins/link.cjs");
const { createServerMessageSchema, MESSAGE, SETTINGS_CHANGED } = require("./protocol.cjs");
const { runnableCopy } = require("./runnable-copy.cjs");
const { startServer } = require("./server-link.cjs");

const TOKEN_LENGTH = 8;
const ENTRY_FILE = "entry.mjs";

/** @typedef {import("./options.cjs").RunnerParts} RunnerParts */
/** @typedef {import("./protocol.cjs").ServerMessage} ServerMessage */

/**
 * A module that imports every host entrypoint, so the server's graph holds them all, added and removed ones too.
 * @param {string} folder The entrypoints folder, relative to the extension folder.
 */
function entrySource(folder) {
  const patterns = [`/${folder}/*.ts`, `!/${folder}/*.*.ts`, `/${folder}/*/index.ts`];
  return `export const entrypoints = import.meta.glob(${JSON.stringify(patterns)});\n`;
}

/** @param {{ options: RunnerParts["options"], root: string, entry: string }} parts */
function serverArguments({ options, root, entry }) {
  const framework = realpathSync.native(path.join(options.packageFolder, "src"));
  // A linked vscode-svelte outside the extension folder is watched too
  const isOutside = path.relative(root, framework).startsWith("..");
  const isInstalled = framework.split(path.sep).includes("node_modules");
  return [
    ["--root", root],
    ["--entry", entry],
    (options.aliases ?? []).flatMap(([find, replacement]) => ["--alias", `${find}=${replacement}`]),
    options.rootAlias ? ["--alias", `@=${root}`] : [],
    // An entry written before these existed has none
    (options.defines ?? []).flatMap(([name, value]) => ["--define", `${name}=${value}`]),
    isOutside && !isInstalled ? ["--framework", framework] : [],
    options.pluginConfig ? ["--compile-scripts"] : [],
    // The server watches the settings, and prints this line once they differ
    ["--settings-changed", SETTINGS_CHANGED]
  ].flat();
}

/**
 * Starts `vscode-hot` for the extension, and a runner of what it serves.
 * @param {RunnerParts} parts
 */
async function createNativeRunner({ options, api, fetch: ownFetch, log, onEdited, onReconfigured }) {
  const binary = options.serverBinary;

  /** @type {import("./protocol.cjs").Zod} */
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
  const schema = createServerMessageSchema(z);
  const root = realpathSync.native(options.root);
  const scratch = realpathSync.native(mkdtempSync(path.join(tmpdir(), "vscode-hot-")));
  const entry = path.join(scratch, ENTRY_FILE);
  writeFileSync(entry, entrySource(options.entrypointsFolder));

  /** @type {Map<number, PromiseWithResolvers<string>>} */
  const fetches = new Map();
  let fetchCount = 0;
  /** @type {PromiseWithResolvers<void>} */
  const started = Promise.withResolvers();
  /** @type {Error | undefined} */
  let lost;

  /** @param {string} id */
  function fetchCode(id) {
    if (lost) {
      return Promise.reject(lost);
    }

    fetchCount += 1;
    /** @type {PromiseWithResolvers<string>} */
    const pending = Promise.withResolvers();
    fetches.set(fetchCount, pending);
    link.send({
      type: MESSAGE.FETCH,
      requestId: fetchCount,
      id
    });
    return pending.promise;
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

  const graph = createModuleGraph({
    fetchCode,
    staticOf: specifiers(false),
    dynamicOf: specifiers(true),
    // The server names real paths; the extension knows its files by the folder it was installed from
    fileOf(id) {
      const relative = path.relative(root, id);
      return relative.startsWith("..") ? path.resolve(id) : path.join(options.root, relative);
    },
    api,
    fetch: ownFetch,
    // Where the webviews are served: a constant of each module, as one global would serve every extension
    preamble: `const ${options.originGlobal}=${JSON.stringify(options.origin)};`,
    token: randomUUID().slice(0, TOKEN_LENGTH)
  });
  const hooks = registerHooks(graph.hooks);
  // Only a config with plugins pays for them
  const plugins = options.pluginConfig
    ? startPluginSidecar({
        root,
        packageFolder: options.packageFolder,
        configFile: options.pluginConfig,
        stubFolder: scratch,
        log,
        onReconfigured
      })
    : undefined;

  /** @param {{ requestId: number, id: string, source: string }} request */
  async function compile({ requestId, id, source }) {
    /** @type {string[]} */
    let inputs = [];
    try {
      const made = await plugins?.compile({
        id,
        source
      });
      inputs = made?.inputs ?? [];

      if (made?.error !== undefined) {
        throw new Error(made.error);
      }

      link.send({
        type: MESSAGE.COMPILED,
        requestId,
        code:
          made?.code ??
          compileModule({
            id,
            source
          }),
        inputs
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      link.send({
        type: MESSAGE.COMPILE_FAILED,
        requestId,
        message,
        inputs
      });
    }
  }

  /** Hands the edited modules to the swapper; the server holds further changes until they are applied. */
  async function apply(/** @type {Extract<ServerMessage, { type: "update" | "restart" }>} */ command) {
    const entryId = entry.replaceAll("\\", "/");
    graph.supply(command.modules.filter(({ id }) => id !== entryId));
    // The entry alone changes when an entrypoint was added or removed, which the swapper reads from the folder
    await onEdited(command.invalidated.filter(id => id !== entryId));
    graph.discardSupplied();
    link.send({
      type: MESSAGE.APPLIED,
      isOk: true
    });
  }

  async function begin(/** @type {string} */ entryId) {
    // Fetched, so the server learns what it imports; never run, so a broken entrypoint fails alone
    await fetchCode(entryId);
    link.send({
      type: MESSAGE.APPLIED,
      isOk: true
    });
    started.resolve();
  }

  /** @param {unknown} json */
  function receive(json) {
    const message = schema.parse(json);
    switch (message.type) {
      case MESSAGE.MODULE:
        fetches.get(message.requestId)?.resolve(message.code);
        fetches.delete(message.requestId);
        break;
      case MESSAGE.FAILED:
        fetches.get(message.requestId)?.reject(new Error(message.message));
        fetches.delete(message.requestId);
        break;
      case MESSAGE.COMPILE:
        compile(message).catch(error => log(String(error)));
        break;
      case MESSAGE.START:
        begin(message.entry).catch(started.reject);
        break;
      default:
        apply(message).catch(error => log(String(error)));
    }
  }

  const link = startServer({
    binary: runnableCopy({ binary }),
    args: serverArguments({
      options,
      root,
      entry
    }),
    cwd: root,
    receive,
    log,
    onSettingsChanged: onReconfigured,
    onLost(reason) {
      lost = reason;
      log(reason.message);
      started.reject(reason);
      for (const pending of fetches.values()) {
        pending.reject(reason);
      }
      fetches.clear();
    }
  });

  async function close() {
    hooks.deregister();
    graph.close();
    await link.close();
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
