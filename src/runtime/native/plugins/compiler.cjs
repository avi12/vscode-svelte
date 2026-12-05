// @ts-check
// The host Vite config's plugins over one module: Vite's own plugin container resolves, loads and transforms it. The
// server knows only files, so an import a plugin answers is rewritten: to the file it leads to, or, for a module that
// is no file, to a stub that holds its id
"use strict";
const { AsyncLocalStorage } = require("node:async_hooks");
const { createHash } = require("node:crypto");
const { statSync } = require("node:fs");
const { readFile, writeFile } = require("node:fs/promises");
const { isBuiltin } = require("node:module");
const path = require("node:path");
const { importFromFolder } = require("../../host/import-from-folder.cjs");
const { VSCODE_SPECIFIER } = require("../options.cjs");

const STUB_SUFFIX = ".vite-virtual";
const STUB_NAME_LENGTH = 16;
/** The files the server would run as they are; what else a plugin leaves alone is not its module. */
const SCRIPT = /\.m?[jt]s$/u;
/** The import queries the server answers itself. */
const SERVER_QUERIES = new Set(["raw", "url"]);
/**
 * Vite's plugins that run beside the config's: resolution and TypeScript. The rest of what Vite does, such as
 * `define`, globs and the environment, is the server's.
 */
const VITE_PLUGINS = [
  "alias",
  "vite:resolve-builtin:get-environment",
  "builtin:vite-resolve",
  "builtin:oxc-runtime",
  "vite:oxc"
];
/** The Svelte plugin, which host modules have no use for. */
const SVELTE_PLUGIN = "vite-plugin-svelte";
const ENVIRONMENT = "ssr";

/** @typedef {import("./messages.cjs").Compiled} Compiled */
/** @typedef {import("./messages.cjs").SidecarParts} SidecarParts */
/** @typedef {typeof import("vite")} Vite */

/** @param {string} file */
function slashed(file) {
  return file.replaceAll("\\", "/");
}

/** @param {string} id */
function splitQuery(id) {
  const start = id.indexOf("?");
  return start < 0 ? [id, ""] : [id.slice(0, start), id.slice(start + 1)];
}

/** @param {string} file */
function isFile(file) {
  return (
    path.isAbsolute(file) &&
    statSync(file, {
      throwIfNoEntry: false
    })?.isFile() === true
  );
}

/** @param {string} file */
async function digestOf(file) {
  const contents = await readFile(file).catch(() => "");
  return createHash("sha256").update(contents).digest("hex");
}

/**
 * A plugin container of the config, with Vite's own plugins it needs.
 * @param {{ vite: Vite, config: import("vite").InlineConfig, names: ReadonlySet<string> }} parts
 */
async function openContainer({ vite, config, names }) {
  const resolved = await vite.resolveConfig(config, "serve");
  const environment = new vite.DevEnvironment(ENVIRONMENT, resolved, { hot: false });
  const plugins = /** @type {import("vite").Plugin[]} */ (environment.plugins);
  plugins.splice(0, plugins.length, ...plugins.filter(({ name }) => names.has(name)));
  await environment.init();
  await environment.pluginContainer.buildStart();
  return environment;
}

/**
 * The plugins of `written`, which Vite takes nested to any depth and as promises.
 * @param {unknown} written
 * @returns {Promise<string[]>}
 */
async function pluginNames(written) {
  const plugin = await written;
  if (Array.isArray(plugin)) {
    return (await Promise.all(plugin.map(pluginNames))).flat();
  }

  const name = plugin ? String(Object(plugin).name) : "";
  return name && !name.startsWith(SVELTE_PLUGIN) ? [name] : [];
}

/**
 * Compiles host modules with the plugins of the config.
 * @param {SidecarParts} parts
 */
async function createPluginCompiler({ root, packageFolder, configFile, stubFolder }) {
  /** @type {Vite} */
  const vite = await importFromFolder({
    specifier: "vite",
    folder: packageFolder
  });
  /** @type {typeof import("es-module-lexer")} */
  const lexer = await importFromFolder({
    specifier: "es-module-lexer",
    folder: packageFolder
  });
  await lexer.init;
  const loaded = await vite.loadConfigFromFile(
    {
      command: "serve",
      mode: "development"
    },
    configFile,
    root
  );
  const written = loaded?.config ?? {};
  const config = {
    ...written,
    root: written.root ?? root,
    configFile: /** @type {const} */ (false)
  };
  const own = await pluginNames(written.plugins);
  const withPlugins = await openContainer({
    vite,
    config,
    names: new Set([...VITE_PLUGINS, ...own])
  });
  // What an import leads to without the plugins, which tells the imports they answer
  const plain = await openContainer({
    vite,
    config: {
      ...config,
      plugins: []
    },
    names: new Set(VITE_PLUGINS)
  });
  const container = withPlugins.pluginContainer;

  /** The files each compile under way was told of. @type {AsyncLocalStorage<Set<string>>} */
  const recording = new AsyncLocalStorage();
  class Recorded extends Set {
    /**
     * @override
     * @param {string} file
     */
    add(file) {
      recording.getStore()?.add(slashed(path.resolve(root, file)));
      return super.add(file);
    }
  }
  container.watchFiles = new Recorded();

  /** @type {Map<string, string[]>} */
  const inputsOf = new Map();
  /** @type {Map<string, string>} */
  const seen = new Map();

  /** Tells the plugins of the inputs of a module that changed, as Vite's watcher would. @param {string} moduleId */
  async function announceChanges(moduleId) {
    for (const file of inputsOf.get(moduleId) ?? []) {
      const digest = await digestOf(file);
      if (seen.get(file) !== digest) {
        seen.set(file, digest);
        await container.watchChange(file, { event: "update" });
      }
    }
  }

  /** @param {string} id */
  async function stubOf(id) {
    const name = createHash("sha256").update(id).digest("hex").slice(0, STUB_NAME_LENGTH);
    const stub = path.join(stubFolder, name + STUB_SUFFIX);
    await writeFile(stub, id);
    return slashed(stub);
  }

  /**
   * What an import is rewritten to, or nothing where the server reads it as written.
   * @param {{ specifier: string, importer: string, isStubbed: boolean }} parts
   */
  async function targetOf({ specifier, importer, isStubbed }) {
    const isNoFile = specifier === VSCODE_SPECIFIER || isBuiltin(specifier) || specifier.startsWith("data:");
    if (isNoFile) {
      return undefined;
    }

    const found = await container.resolveId(specifier, importer);
    if (!found || found.external) {
      return undefined;
    }

    const [, query = ""] = splitQuery(specifier);
    if (SERVER_QUERIES.has(query)) {
      return undefined;
    }

    // From a stub's folder nothing resolves, so each of its imports names its file
    const isOurs =
      isStubbed || query !== "" || (await plain.pluginContainer.resolveId(specifier, importer))?.id !== found.id;
    if (!isOurs) {
      return undefined;
    }

    const [file = ""] = splitQuery(found.id);
    const isOwnFile = query === "" && isFile(file);
    return isOwnFile ? slashed(file) : stubOf(found.id);
  }

  /** @param {{ code: string, importer: string, isStubbed: boolean }} parts */
  async function rewriteImports({ code, importer, isStubbed }) {
    const edits = await Promise.all(
      lexer.parse(code)[0].map(async found => {
        if (found.type === "import-meta" || !found.specifier) {
          return undefined;
        }

        const target = await targetOf({
          specifier: found.specifier,
          importer,
          isStubbed
        });
        if (target === undefined) {
          return undefined;
        }

        // A literal `import()` spans its quotes, a static one only what is between them
        const literal = JSON.stringify(target);
        return {
          start: found.start,
          end: found.end,
          text: found.type === "dynamic" ? literal : literal.slice(1, -1)
        };
      })
    );
    // From the end, so the positions before an edit hold
    let rewritten = code;
    for (const edit of edits.toReversed()) {
      if (edit) {
        rewritten = rewritten.slice(0, edit.start) + edit.text + rewritten.slice(edit.end);
      }
    }
    return rewritten;
  }

  /** @param {{ id: string, source: string }} module */
  async function transform({ id, source }) {
    const isStubbed = id.endsWith(STUB_SUFFIX);
    const moduleId = isStubbed ? source : id;
    await announceChanges(moduleId);
    const result = await container.load(moduleId);
    const given = typeof result === "string" ? { code: result } : result;
    let text = given?.code ?? source;
    if (isStubbed && !given) {
      const [file = ""] = splitQuery(moduleId);
      recording.getStore()?.add(file);
      text = await readFile(file, "utf8");
    }

    const { code, map } = await container.transform(text, moduleId);
    const isUntouched = !isStubbed && !given && code === source && !SCRIPT.test(id);
    if (isUntouched) {
      return null;
    }

    const rewritten = await rewriteImports({
      code,
      importer: moduleId,
      isStubbed
    });
    if (!map || !("mappings" in map) || !map.mappings) {
      return rewritten;
    }

    const encoded = Buffer.from(JSON.stringify(map)).toString("base64");
    return `${rewritten}\n//# sourceMappingURL=data:application/json;base64,${encoded}`;
  }

  /**
   * @param {{ id: string, source: string }} module
   * @returns {Promise<Compiled>}
   */
  async function compile(module) {
    /** @type {Set<string>} */
    const recorded = new Set();
    /** @type {{ code: string | null, error?: string }} */
    let made;
    try {
      made = {
        code: await recording.run(recorded, () => transform(module))
      };
    } catch (error) {
      made = {
        code: null,
        error: error instanceof Error ? error.message : String(error)
      };
    }

    recorded.delete(module.id);
    const inputs = [...recorded];
    const moduleId = module.id.endsWith(STUB_SUFFIX) ? module.source : module.id;
    inputsOf.set(moduleId, inputs);
    await Promise.all(inputs.map(async file => seen.set(file, await digestOf(file))));
    return {
      ...made,
      inputs
    };
  }

  return {
    compile,
    /** The config file and what it imports. */
    configFiles: [configFile, ...(loaded?.dependencies ?? []).map(file => path.resolve(root, file))],
    close: () => Promise.all([withPlugins.close(), plain.close()])
  };
}

module.exports = { createPluginCompiler };
