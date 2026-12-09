// @ts-check
// `vscode-web`'s transform: what it cannot make of a file by itself is made with the pages' own Vite config, as `build`
// makes it. Its plugins, preprocessors and PostCSS run over stylesheets and other files, a `?worker` is bundled and
// `?inline`, `?init` and what a plugin answers are the file's module. Components are Svelte's, not this hook's. It all
// runs in the server compiler's thread for project settings, which is replaced once a module it loaded changes.
// Plain JavaScript, as the compiler's process loads it from under `node_modules`
import { createHash } from "node:crypto";
import { mkdirSync, realpathSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { createPluginCompiler } from "#runtime/native/plugins/compiler.cjs";

/** The variable the pages' server is started with, which holds {@link PagesSettings} as JSON. */
export const PAGES_SETTINGS = "VSCODE_SVELTE_PAGES";

/**
 * @typedef {object} PagesSettings
 * @property {string} root The extension folder, whose Vite runs.
 * @property {string} folder The pages' folder, the root of their Vite config.
 * @property {string} packageFolder vscode-svelte's folder.
 * @property {string} [configFile] The pages' Vite config, where there is one.
 */

const STUBS_FOLDER = "vscode-svelte-pages-stubs";
const KEY_LENGTH = 12;
const SCRIPT = /\.[cm]?[jt]s$/u;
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

/** @returns {PagesSettings} */
function settings() {
  return JSON.parse(process.env[PAGES_SETTINGS] ?? "{}");
}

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

/** @type {{ compiling: ReturnType<typeof createPluginCompiler>, stamp: string } | undefined} */
let running;

/** The plugins' compiler, made anew once a config differs, which it reads once. */
function compilerFor(/** @type {string} */ stamp) {
  if (running?.stamp === stamp) {
    return running.compiling;
  }

  running?.compiling.then(({ close }) => close()).catch(error => console.error(String(error)));
  const { root, folder, packageFolder, configFile } = settings();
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
    isPages: true
  });
  running = {
    compiling,
    stamp
  };
  return compiling;
}

/** @param {{ id: string, source: string }} module */
export async function transform({ id, source }) {
  const [file = id, query = ""] = id.split("?");
  // Installed scripts are finished ones, which the plugins leave to the server
  const isInstalledScript = query === "" && SCRIPT.test(file) && file.includes("/node_modules/");
  if (isInstalledScript) {
    return undefined;
  }

  const read = configs();
  const { compile } = await compilerFor(JSON.stringify(read));
  const { code, isStylesheet, inputs, error } = await compile({
    id,
    source
  });
  if (error !== undefined) {
    throw new Error(error);
  }

  if (code === null) {
    return undefined;
  }

  const made = [...inputs, ...read.map(config => config.file)];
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
