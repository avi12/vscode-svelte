// What the web extension host gets as bundles: each dependency, and the loader `dev --web` writes to `browser`
import { fileURLToPath } from "node:url";

import type { Plugin } from "vite";

import { ModuleFormat } from "#commands/build/format.ts";
import { nodeBuiltinsPlugin } from "#commands/build/node-builtins.ts";
import type { Vite } from "#shared/vite/own-vite.ts";

const VSCODE_MODULE = "vscode";
const SOURCE_ID = "virtual:vscode-svelte/web";
const RESOLVED_SOURCE_ID = `\0${SOURCE_ID}`;

function runtimeFile(file: string) {
  return fileURLToPath(new URL(`../../runtime/web/${file}`, import.meta.url)).replaceAll("\\", "/");
}

/** The Node modules the shared runtime names, each answered by its stand-in for a web worker. */
/** The stand-in whose module the runtime imports as one value. */
const DEFAULTED_SHIM = "shims/path.ts";
const SHIMS = [
  ["node:async_hooks", "shims/async-hooks.ts"],
  ["node:fs", "shims/fs.ts"],
  ["node:path", "shims/path.ts"],
  ["node:perf_hooks", "shims/perf-hooks.ts"],
  ["node:util", "shims/util.ts"]
] as const;

interface Bundled {
  vite: Vite;
  root: string;
  entry: string;
  plugins: Plugin[];
  alias: Record<string, string>;
}

/** One CommonJS file in memory, which requires only `vscode`. */
async function bundle({ vite, root, entry, plugins, alias }: Bundled) {
  const built = await vite.build({
    root,
    configFile: false,
    logLevel: "silent",
    plugins,
    resolve: {
      alias
    },
    define: {
      "process.env.NODE_ENV": JSON.stringify("development")
    },
    build: {
      write: false,
      target: "es2022",
      minify: false,
      copyPublicDir: false,
      lib: {
        entry,
        formats: [ModuleFormat.CJS]
      },
      rollupOptions: {
        input: entry,
        external: [VSCODE_MODULE],
        output: {
          codeSplitting: false,
          exports: "named"
        }
      }
    }
  });
  const [first] = [built].flat();
  const code = first && "output" in first ? first.output[0].code : undefined;
  if (code === undefined) {
    throw new Error(`Nothing was built from ${entry}`);
  }

  return code;
}

/** A dependency, with what it depends on. */
export function bundleDependency({ vite, root, file }: { vite: Vite; root: string; file: string }) {
  return bundle({
    vite,
    root,
    entry: file,
    plugins: [nodeBuiltinsPlugin(root)],
    alias: {}
  });
}

/** The web runtime's stand-ins for what it names of Node. */
function shimAliases() {
  return Object.fromEntries(SHIMS.map(([name, file]) => [name, runtimeFile(file)]));
}

/** Gives a stand-in the default export that Node's module has, which holds all the named ones. */
function shimDefaults() {
  const defaulted = runtimeFile(DEFAULTED_SHIM);
  return {
    name: "vscode-svelte:shim-defaults",
    transform: (code, id) =>
      id === defaulted ? `${code}\nimport * as self from ${JSON.stringify(id)};\nexport default self;\n` : undefined
  } satisfies Plugin;
}

/** A virtual module of `source`, which names the runtime's files. */
function bundleSource({ vite, root, source }: { vite: Vite; root: string; source: string }) {
  return bundle({
    vite,
    root,
    entry: SOURCE_ID,
    plugins: [
      shimDefaults(),
      {
        name: "vscode-svelte:web-source",
        resolveId: id => (id === SOURCE_ID ? RESOLVED_SOURCE_ID : undefined),
        load: id => (id === RESOLVED_SOURCE_ID ? source : undefined)
      }
    ],
    alias: shimAliases()
  });
}

/** The extension's entry in `dev --web`: the bootstrap of the web runtime, told where the bridge is. */
export function bundleLoader({ vite, root, url }: { vite: Vite; root: string; url: string }) {
  const source = [
    `import { createWebLoader } from ${JSON.stringify(runtimeFile("loader.ts"))};`,
    `export const { activate, deactivate } = createWebLoader({ url: ${JSON.stringify(url)} });`
  ].join("\n");
  return bundleSource({
    vite,
    root,
    source
  });
}

/** The web runtime the bootstrap runs, which it swaps by asking for this anew. */
export function bundleRuntime({ vite, root }: { vite: Vite; root: string }) {
  return bundleSource({
    vite,
    root,
    source: `export { start } from ${JSON.stringify(runtimeFile("session.ts"))};`
  });
}
