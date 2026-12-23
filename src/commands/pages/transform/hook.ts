// `vscode-web`'s transform: what it cannot make of a file by itself is made with the pages' own Vite config, as `build`
// makes it. Its plugins, preprocessors and PostCSS run over stylesheets and other files, a `?worker` is bundled
// (`worker.ts`) and `?inline`, `?init` and what a plugin answers are the file's module. Components are Svelte's, not
// this hook's. It all runs in the server compiler's thread for project settings, which is replaced once a module it
// loaded changes.
import { createHash } from "node:crypto";
import { mkdirSync, realpathSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import * as z from "zod/mini";

import { rootAliases } from "#runtime/host/root-alias.ts";
import { isStub } from "#runtime/native/plugins/compile-parts/stub-names.ts";
import { createPluginCompiler } from "#runtime/native/plugins/compiler.ts";

import { workerModule } from "./worker.ts";

/** The variable the pages' server is started with, which holds {@link PagesSettings} as JSON. */
export const PAGES_SETTINGS = "VSCODE_SVELTE_PAGES";

const settingsSchema = z.object({
  /** The extension folder, whose Vite runs. */
  root: z.string(),
  /** The pages' folder, the root of their Vite config. */
  folder: z.string(),
  /** vscode-svelte's folder. */
  packageFolder: z.string(),
  /** The pages' Vite config, where there is one. */
  configFile: z.optional(z.string()),
  /** Whether `@/` is the extension folder in every module, as `build` has it. */
  isRootAliased: z.boolean()
});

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

function settings() {
  return settingsSchema.parse(JSON.parse(process.env[PAGES_SETTINGS] ?? "{}"));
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

/** What `vscode-web` calls on each file it cannot compile itself. */
export async function transform({ id, source }: { id: string; source: string }) {
  const [file = id, query = ""] = id.split("?");
  // Installed scripts are finished ones, which the plugins leave to the server
  const isInstalledScript = query === "" && SCRIPT.test(file) && file.includes("/node_modules/");
  if (isInstalledScript) {
    return undefined;
  }

  const read = configs();
  const configFiles = read.map(config => config.file);
  const { root, folder, configFile, isRootAliased } = settings();
  const worker = await workerModule({
    id: isStub(id) ? source : id,
    root,
    folder,
    configFile,
    aliases: rootAliases({
      root,
      isEnabled: isRootAliased
    })
  });
  if (worker !== undefined) {
    return {
      code: worker.code,
      inputs: [...worker.inputs, ...configFiles]
    };
  }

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

  const made = [...inputs, ...configFiles];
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
