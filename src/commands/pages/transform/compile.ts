// A page's file made with the pages' own Vite config, as `build` makes it. Its plugins, preprocessors and PostCSS run
// over stylesheets and other files, a `?worker` is bundled (`worker.ts`) and `?inline`, `?init` and what a plugin
// answers are the file's module.
import { createHash } from "node:crypto";
import { mkdirSync, realpathSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { stripVTControlCharacters } from "node:util";

import { rootAliases } from "#runtime/host/root-alias.ts";
import { splitQuery } from "#runtime/native/plugins/compile-parts/module-ids.ts";
import { isStub } from "#runtime/native/plugins/compile-parts/stub-names.ts";
import { createPluginCompiler } from "#runtime/native/plugins/compiler.ts";

import { settings } from "./settings.ts";
import { workerModule } from "./worker.ts";

const STUBS_FOLDER = "vscode-svelte-pages-stubs";
const KEY_LENGTH = 12;
/** Where `postcss-load-config` looks. */
const POSTCSS_CONFIGS = [
  ".postcssrc",
  ".postcssrc.json",
  ".postcssrc.yaml",
  ".postcssrc.yml",
  ".postcssrc.js",
  ".postcssrc.cjs",
  ".postcssrc.mjs",
  ".postcssrc.ts",
  "postcss.config.js",
  "postcss.config.cjs",
  "postcss.config.mjs",
  "postcss.config.ts",
  "postcss.config.cts",
  "postcss.config.mts"
];

/** The configs that are there, with when each was written. */
function configs() {
  const { root, folder, configFile } = settings();
  const candidates = [
    ...(configFile ? [configFile] : []),
    ...[folder, root].flatMap(place => POSTCSS_CONFIGS.map(name => path.join(place, name)))
  ];
  return candidates.flatMap(file => {
    const found = statSync(file, { throwIfNoEntry: false });
    return found
      ? [
          {
            file,
            writtenAt: found.mtimeMs
          }
        ]
      : [];
  });
}

interface Running {
  compiling: ReturnType<typeof createPluginCompiler>;
  stamp: string;
}

let running: Running | undefined;

/** The plugins' compiler, made anew once a config differs, which it reads once. */
function compilerFor(stamp: string) {
  if (running?.stamp === stamp) {
    return running.compiling;
  }

  running?.compiling.then(({ close }) => close()).catch(error => console.error(String(error)));
  const { root, folder, packageFolder, configFile, isRootAliased } = settings();
  const key = createHash("sha256").update(folder).digest("hex").slice(0, KEY_LENGTH);
  // One folder per extension, as a stub's content is its name's
  const stubFolder = path.join(realpathSync.native(tmpdir()), STUBS_FOLDER, key);
  mkdirSync(stubFolder, { recursive: true });
  const compiling = createPluginCompiler({
    root: folder,
    packageFolder,
    viteFolder: root,
    sourceRoot: root,
    configFile,
    stubFolder,
    isPages: true,
    aliases: rootAliases({
      root,
      isEnabled: isRootAliased
    })
  });
  running = {
    compiling,
    stamp
  };
  return compiling;
}

/**
 * The module of a worker or a stylesheet that was not made, which fails with the reason. The server forgets what a file
 * without a module was made from, so it would not see the edit that mends an import of it.
 */
function failing({ reason, isStylesheet = false }: { reason: string; isStylesheet?: boolean | undefined }) {
  return [
    // As the sheet itself does, so the mended one replaces this one alone
    ...(isStylesheet ? ["import.meta.hot.accept();"] : []),
    `throw new Error(${JSON.stringify(stripVTControlCharacters(reason))});`,
    "export default undefined;"
  ].join("\n");
}

/** The module made of a file, and the other files it was made from; `undefined` for one the config leaves alone. */
export async function compileWithVite({ id, source }: { id: string; source: string }) {
  const { root, folder, configFile, isRootAliased, polyfills } = settings();
  const read = configs();
  const configFiles = read.map(config => config.file);
  const worker = await workerModule({
    id: isStub(id) ? source : id,
    root,
    folder,
    configFile,
    polyfills,
    aliases: rootAliases({
      root,
      isEnabled: isRootAliased
    })
  });
  if (worker !== undefined) {
    return {
      code: worker.error === undefined ? worker.code : failing({ reason: worker.error }),
      inputs: [...worker.inputs, ...configFiles]
    };
  }

  const { compile } = await compilerFor(JSON.stringify(read));
  const { code, isStylesheet, inputs, error } = await compile({
    id,
    source
  });
  const made = [...inputs, ...configFiles];
  if (error !== undefined) {
    const isInline = splitQuery(id)[1].split("&").includes("inline");
    if (isStylesheet || isInline) {
      return {
        code: failing({
          reason: error,
          isStylesheet
        }),
        inputs: made
      };
    }

    throw new Error(error);
  }

  if (code === null) {
    return undefined;
  }

  return isStylesheet
    ? {
        css: code,
        inputs: made
      }
    : {
        code,
        inputs: made
      };
}
