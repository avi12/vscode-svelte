// The host Vite config's plugins over one module: Vite's own plugin container resolves, loads and transforms it. The
// server knows only files, so an import a plugin answers is rewritten: to the file it leads to, or, for a module that
// is no file, to a stub that holds its id

import { AsyncLocalStorage } from "node:async_hooks";
import { readFile } from "node:fs/promises";
import path from "node:path";

import type * as esModuleLexerTypes from "es-module-lexer";
import type { Alias } from "vite";

import { importFromFolder } from "#runtime/host/import-from-folder.ts";
import { compileModule } from "#runtime/native/modules/compile.ts";
import { mapLimit } from "#runtime/shared/map-limit.ts";
import { loadZod } from "#runtime/shared/zod/load.ts";

import { classFields } from "./class-fields.ts";
import {
  CSS_PLUGIN,
  Environment,
  isPlacedError,
  isPluginList,
  openContainer,
  pluginNames,
  servedByPages,
  VITE_PLUGINS,
  viteConfigOf
} from "./compile-parts/container.ts";
import type { Vite } from "./compile-parts/container.ts";
import { ABSENT, digestOf, isFile } from "./compile-parts/file-io.ts";
import { createImportRewriter } from "./compile-parts/import-rewrite.ts";
import { slashed, splitQuery } from "./compile-parts/module-ids.ts";
import { isStub } from "./compile-parts/stub-names.ts";
import { createDevServer } from "./dev-server.ts";
import type { Compiled } from "./messages.ts";
import type { SidecarParts } from "./messages.ts";
import type { HotPayload } from "./messages.ts";
import { lacksSyntax, olderEnginePlugins } from "./older-engine.ts";
import { sheetsOf } from "./page-parts/sheet-imports.ts";
import { createSheetResolver } from "./page-parts/sheet-resolver.ts";
import { createPageModules, isStylesheet, STYLESHEET } from "./pages.ts";

/** What Vite's watcher calls a change of a file, by the digests before and after it. */
function eventOf({ before, digest }: { before: string; digest: string }) {
  if (digest === ABSENT) {
    return "delete";
  }

  return before === ABSENT ? "create" : "update";
}

/** The files the server would run as they are; what else a plugin leaves alone is not its module. */
const SCRIPT = /\.m?[jt]s$/u;

/**
 * Compiles modules with the plugins of the config: the host modules', or with `isPages` the pages', whose stylesheets
 * also go through Vite's CSS plugin. `viteFolder` is where Vite is installed, if not `packageFolder`, and `aliases` are
 * the pages' beside their config's. `v8Version` is that of the extension host that runs what comes out.
 */
export async function createPluginCompiler({
  root,
  packageFolder,
  configFile,
  stubFolder,
  send = () => {},
  watch = () => {},
  isPages = false,
  viteFolder = packageFolder,
  sourceRoot = root,
  aliases = [],
  v8Version
}: SidecarParts & {
  send?: (payload: HotPayload) => void;
  watch?: (file: string) => void;
  isPages?: boolean;
  viteFolder?: string;
  sourceRoot?: string;
  aliases?: readonly Alias[];
  v8Version?: string;
}) {
  loadZod(packageFolder);
  const vite: Vite = await importFromFolder({
    specifier: "vite",
    folder: viteFolder
  });

  const lexer: typeof esModuleLexerTypes = await importFromFolder({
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
  const config = viteConfigOf({
    written,
    isPages,
    root
  });
  const sheetResolver = createSheetResolver();
  const framework = isPages ? [servedByPages(aliases), sheetResolver.plugin] : [];
  const isOlder = v8Version !== undefined && lacksSyntax(v8Version);
  const lowering = isOlder
    ? await olderEnginePlugins({
        vite,
        viteFolder,
        v8Version
      })
    : [];
  const fields = classFields({
    vite,
    viteFolder
  });
  const environmentName = isPages ? Environment.PAGES : Environment.HOST;
  const own = await pluginNames(written.plugins);
  const withPlugins = await openContainer({
    vite,
    config: {
      ...config,
      plugins: [written.plugins, ...framework, fields, ...lowering]
    },
    names: new Set([
      ...VITE_PLUGINS,
      ...(isPages ? [CSS_PLUGIN] : []),
      ...own,
      fields.name,
      ...lowering.map(({ name }) => name)
    ]),
    name: environmentName
  });
  // What an import leads to without the plugins, which tells the imports they answer
  const plain = await openContainer({
    vite,
    config: {
      ...config,
      plugins: framework
    },
    names: new Set(VITE_PLUGINS),
    name: environmentName
  });
  const container = withPlugins.pluginContainer;

  /** The files each compile under way was told of. */
  const recording: AsyncLocalStorage<Set<string>> = new AsyncLocalStorage();
  class Recorded extends Set<string> {
    override add(file: string) {
      recording.getStore()?.add(slashed(path.resolve(root, file)));
      return super.add(file);
    }
  }
  container.watchFiles = new Recorded();
  const environmentPlugins: unknown = withPlugins.plugins;
  const server = await createDevServer({
    plugins: isPluginList(environmentPlugins) ? environmentPlugins.filter(({ name }) => own.includes(name)) : [],
    environment: withPlugins,
    watch,
    send
  });

  const pages = isPages
    ? createPageModules({
        viteRoot: withPlugins.resolved.root,
        container,
        sourceRoot,
        record: file => recording.getStore()?.add(slashed(file))
      })
    : undefined;

  const inputsOf: Map<string, string[]> = new Map();

  const seen: Map<string, string> = new Map();

  /**
   * Tells the plugins of the files of a module that changed, as Vite's watcher would: `watchChange`, then the hooks of
   * an edit.
   * @returns Whether files changed and a plugin took every change on itself
   */
  async function announceChanges(moduleId: string) {
    const [own = ""] = splitQuery(moduleId);
    const known = [...(isFile(own) ? [slashed(own)] : []), ...(inputsOf.get(moduleId) ?? [])];

    const handled: boolean[] = [];
    for (const file of new Set(known)) {
      const digest = await digestOf(file);
      const before = seen.get(file);
      seen.set(file, digest);
      const isChanged = before !== undefined && before !== digest;
      if (isChanged) {
        const event = eventOf({
          before,
          digest
        });
        // The resolvers look anew only for a file that came or went
        if (event !== "update") {
          sheetResolver.forget();
        }

        await container.watchChange(file, { event });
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

  const { rawModule, rewriteImports } = createImportRewriter({
    lexer,
    container,
    plain: plain.pluginContainer,
    stubFolder
  });

  /** What the plugins load of a module, once they have seen what a virtual stylesheet of the pages is made of. */
  async function loadByPlugins({ moduleId, isStubbed }: { moduleId: string; isStubbed: boolean }) {
    const [asked = ""] = splitQuery(moduleId);
    const isVirtualStyle = isStubbed && STYLESHEET.test(asked);
    if (isVirtualStyle) {
      await pages?.scanSources();
    }

    const result = await container.load(moduleId);
    return typeof result === "string" ? { code: result } : result;
  }

  /**
   * A module made here rather than by the plugins' `transform` alone: the pages' stylesheet, or a query no plugin loads,
   * such as `?inline`; `undefined` for any other.
   */
  async function ownModule({
    servedAs,
    moduleId,
    source,
    given,
    isStubbed
  }: {
    /** The module as the server names it: a stub's file, or the module itself. */
    servedAs: string;
    moduleId: string;
    source: string;
    given: string | undefined;
    isStubbed: boolean;
  }) {
    const [asked = "", query = ""] = splitQuery(moduleId);
    const isOnDisk = given === undefined && isFile(asked);
    // A stub holds the id of its module, not the file's text
    const isUnread = isStubbed && isOnDisk;
    const made = await pages?.stylesheet({
      id: moduleId,
      servedAs,
      text: isUnread ? await readFile(asked, "utf8") : (given ?? source)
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

  /** The text of a stub's file, which the plugins are given as the server gives a file's. */
  async function stubbedText(moduleId: string) {
    const [file = "", query = ""] = splitQuery(moduleId);
    recording.getStore()?.add(file);
    return query === "raw" ? rawModule(file) : readFile(file, "utf8");
  }

  async function transform({ id, source }: { id: string; source: string }) {
    const isStubbed = isStub(id);
    const moduleId = isStubbed ? source : id;
    const given = await loadByPlugins({
      moduleId,
      isStubbed
    });
    const own = await ownModule({
      servedAs: id,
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

  async function compile(module: { id: string; source: string }) {
    const recorded: Set<string> = new Set();

    let made: {
      code: string | null;
      error?: string;
    };
    let isHandled = false;
    const moduleId = isStub(module.id) ? module.source : module.id;
    try {
      isHandled = await announceChanges(moduleId);
      made = {
        code: await recording.run(recorded, () => transform(module))
      };
    } catch (error) {
      made = {
        code: null,
        error: error instanceof Error ? error.message : String(error)
      };
      // A plugin such as PostCSS's says what it read once it is done, so for a module it could not finish these are the
      // files of its last version, and the one the error is in
      const known = [...(inputsOf.get(moduleId) ?? []), ...(isPlacedError(error) ? [error.id] : [])];
      // Nor does it say which file it looked for in vain, whose coming mends the stylesheet
      const [own = ""] = splitQuery(moduleId);
      const sheets = STYLESHEET.test(own) && isFile(own) ? sheetsOf(own) : undefined;
      for (const file of [...known.filter(isFile), ...(sheets?.present ?? []), ...(sheets?.missing ?? [])]) {
        recorded.add(slashed(file));
      }
    }

    recorded.delete(module.id);
    const inputs = [...recorded];
    inputsOf.set(moduleId, inputs);
    await mapLimit({
      items: inputs,
      run: async file => seen.set(file, await digestOf(file))
    });
    const compiled: Compiled = {
      ...made,
      // A stylesheet of the pages' stays CSS, for their server to make a module of
      isStylesheet: isPages && isStylesheet(moduleId),
      inputs,
      isHandled
    };
    return compiled;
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
