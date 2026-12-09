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
const { compileModule } = require("../modules/compile.cjs");
const { createDevServer } = require("./dev-server.cjs");
const { createPageModules, isStylesheet, STYLESHEET } = require("./pages.cjs");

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
/** The environment the plugins run in: the extension host's is a server's, the pages' a browser's. */
const Environment = /** @type {const} */ ({
  HOST: "ssr",
  PAGES: "client"
});
/** The stylesheets Vite's preprocessors and PostCSS compile. */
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
 * @param {{ vite: Vite, config: import("vite").InlineConfig, names: ReadonlySet<string>, name: string }} parts
 */
async function openContainer({ vite, config, names, name }) {
  const resolved = await vite.resolveConfig(config, "serve");
  const environment = new vite.DevEnvironment(name, resolved, { hot: false });
  const plugins = /** @type {import("vite").Plugin[]} */ (environment.plugins);
  plugins.splice(0, plugins.length, ...plugins.filter(({ name }) => names.has(name)));
  // Vite runs the start and end hooks for its client environment alone, and this one is the only one here
  for (const plugin of plugins) {
    plugin.perEnvironmentStartEndDuringDev = true;
  }
  await environment.init();
  await environment.pluginContainer.buildStart();
  return Object.assign(environment, { resolved });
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
 * Compiles modules with the plugins of the config: the host modules', or with `isPages` the pages', whose stylesheets
 * also go through Vite's preprocessors and PostCSS. `viteFolder` is where Vite is installed, if not `packageFolder`.
 * @param {SidecarParts & {
 *   send?: (payload: import("./messages.cjs").HotPayload) => void,
 *   watch?: (file: string) => void,
 *   isPages?: boolean,
 *   viteFolder?: string,
 *   sourceRoot?: string
 * }} parts
 */
async function createPluginCompiler({
  root,
  packageFolder,
  configFile,
  stubFolder,
  send = () => {},
  watch = () => {},
  isPages = false,
  viteFolder = packageFolder,
  sourceRoot = root
}) {
  /** @type {Vite} */
  const vite = await importFromFolder({
    specifier: "vite",
    folder: viteFolder
  });
  /** @type {typeof import("es-module-lexer")} */
  const lexer = await importFromFolder({
    specifier: "es-module-lexer",
    folder: packageFolder
  });
  await lexer.init;
  // Without one, Vite would take whichever config it finds, such as the pages'
  const loaded = configFile
    ? await vite.loadConfigFromFile(
        {
          command: "serve",
          mode: "development"
        },
        configFile,
        root
      )
    : null;
  const written = loaded?.config ?? {};
  const config = {
    ...written,
    // The pages' server scopes the names of a CSS module itself
    ...(isPages
      ? {
          css: {
            ...written.css,
            modules: /** @type {const} */ (false)
          },
          // Nothing is pre-bundled: an import resolves to the file the server serves
          optimizeDeps: {
            noDiscovery: true,
            include: []
          }
        }
      : {}),
    root: written.root ?? root,
    configFile: /** @type {const} */ (false)
  };
  const environmentName = isPages ? Environment.PAGES : Environment.HOST;
  const own = await pluginNames(written.plugins);
  const withPlugins = await openContainer({
    vite,
    config,
    names: new Set([...VITE_PLUGINS, ...own]),
    name: environmentName
  });
  // What an import leads to without the plugins, which tells the imports they answer
  const plain = await openContainer({
    vite,
    config: {
      ...config,
      plugins: []
    },
    names: new Set(VITE_PLUGINS),
    name: environmentName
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
  const server = await createDevServer({
    plugins: /** @type {import("vite").Plugin[]} */ (withPlugins.plugins).filter(({ name }) => own.includes(name)),
    environment: withPlugins,
    watch,
    send
  });

  const pages = isPages
    ? createPageModules({
        vite,
        config: withPlugins.resolved,
        container,
        configFile,
        sourceRoot,
        record: file => recording.getStore()?.add(slashed(file))
      })
    : undefined;

  /** @type {Map<string, string[]>} */
  const inputsOf = new Map();
  /** @type {Map<string, string>} */
  const seen = new Map();

  /**
   * Tells the plugins of the files of a module that changed, as Vite's watcher would: `watchChange`, then the hooks of
   * an edit.
   * @param {string} moduleId
   * @returns {Promise<boolean>} Whether files changed and a plugin took every change on itself
   */
  async function announceChanges(moduleId) {
    const [own = ""] = splitQuery(moduleId);
    const known = [...(isFile(own) ? [slashed(own)] : []), ...(inputsOf.get(moduleId) ?? [])];
    /** @type {boolean[]} */
    const handled = [];
    for (const file of new Set(known)) {
      const digest = await digestOf(file);
      const before = seen.get(file);
      seen.set(file, digest);
      const isChanged = before !== undefined && before !== digest;
      if (isChanged) {
        await container.watchChange(file, { event: "update" });
        handled.push(
          await server.hotUpdate({
            file,
            read: () => readFile(file, "utf8")
          })
        );
      }
    }
    return handled.length > 0 && handled.every(Boolean);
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
      // The server answers these itself, unless a plugin has something to say of one
      return (await isAnswered(found.id)) ? stubOf(found.id) : undefined;
    }

    // From a stub's folder nothing resolves, so each of its imports names its file
    const isOurs = isStubbed || (await plain.pluginContainer.resolveId(specifier, importer))?.id !== found.id;
    if (!isOurs) {
      return undefined;
    }

    // The server keeps the query of a file's import, and asks for it by both
    const [file = "", asked = ""] = splitQuery(found.id);
    const isOwnFile = asked === "" && isFile(file);
    return isOwnFile ? slashed(file) : stubOf(found.id);
  }

  /** The ESM of a `?raw` import, before the plugins transform it. @param {string} file */
  async function rawModule(file) {
    return `export default ${JSON.stringify(await readFile(file, "utf8"))};`;
  }

  /** Whether the plugins load a `?raw` or `?url` id, or transform what it would be. @param {string} id */
  async function isAnswered(id) {
    if (await container.load(id)) {
      return true;
    }

    const [file = "", query = ""] = splitQuery(id);
    const isRawFile = query === "raw" && isFile(file);
    if (!isRawFile) {
      return false;
    }

    const written = await rawModule(file);
    return (await container.transform(written, id)).code !== written;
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

  /**
   * What the plugins load of a module, once they have seen what a virtual stylesheet of the pages is made of.
   * @param {{ moduleId: string, isStubbed: boolean }} parts
   */
  async function loadByPlugins({ moduleId, isStubbed }) {
    const [asked = ""] = splitQuery(moduleId);
    const isVirtualStyle = isStubbed && STYLESHEET.test(asked);
    if (isVirtualStyle) {
      await pages?.scanSources();
    }

    const result = await container.load(moduleId);
    return typeof result === "string" ? { code: result } : result;
  }

  /**
   * A module made here rather than by the plugins' `transform`: the pages' worker or stylesheet, or a query no plugin
   * loads, such as `?inline`; `undefined` for any other.
   * @param {{ moduleId: string, source: string, given: string | undefined, isStubbed: boolean }} parts
   */
  async function ownModule({ moduleId, source, given, isStubbed }) {
    const [asked = "", query = ""] = splitQuery(moduleId);
    const isOnDisk = given === undefined && isFile(asked);
    // A stub holds the id of its module, not the file's text
    const isUnread = isStubbed && isOnDisk;
    const made = await pages?.module({
      id: moduleId,
      text: isUnread ? await readFile(asked, "utf8") : (given ?? source),
      isGiven: given !== undefined
    });
    if (made !== undefined) {
      return made;
    }

    const isAskedOfFile = isOnDisk && query !== "" && query !== "raw";
    if (!isAskedOfFile) {
      return undefined;
    }

    recording.getStore()?.add(asked);
    return compileModule({
      id: moduleId,
      source: await readFile(asked, "utf8"),
      packageFolder
    });
  }

  /** The text of a stub's file, which the plugins are given as the server gives a file's. @param {string} moduleId */
  async function stubbedText(moduleId) {
    const [file = "", query = ""] = splitQuery(moduleId);
    recording.getStore()?.add(file);
    return query === "raw" ? rawModule(file) : readFile(file, "utf8");
  }

  /** @param {{ id: string, source: string }} module */
  async function transform({ id, source }) {
    const isStubbed = id.endsWith(STUB_SUFFIX);
    const moduleId = isStubbed ? source : id;
    const given = await loadByPlugins({
      moduleId,
      isStubbed
    });
    const own = await ownModule({
      moduleId,
      source,
      given: given?.code,
      isStubbed
    });
    if (own !== undefined) {
      return own;
    }

    const isStubOfFile = isStubbed && !given;
    const text = isStubOfFile ? await stubbedText(moduleId) : (given?.code ?? source);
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
    return `${rewritten}
//# sourceMappingURL=data:application/json;base64,${encoded}`;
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
    let isHandled = false;
    try {
      isHandled = await announceChanges(module.id.endsWith(STUB_SUFFIX) ? module.source : module.id);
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
      // A stylesheet of the pages' stays CSS, for their server to make a module of
      isStylesheet: isPages && isStylesheet(moduleId),
      inputs,
      isHandled
    };
  }

  return {
    compile,
    /** The config file and what it imports. */
    configFiles: [
      ...(configFile ? [configFile] : []),
      ...(loaded?.dependencies ?? []).map(file => path.resolve(root, file))
    ],
    receive: server.receive,
    // Closing the environment runs the plugins' `buildEnd` and `closeBundle`
    close: () => Promise.all([withPlugins.close(), plain.close()])
  };
}

module.exports = { createPluginCompiler };
