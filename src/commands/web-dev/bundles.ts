// What the web extension host gets as bundles: each dependency, and the loader `dev --web` writes to `browser`
import { fileURLToPath } from "node:url";

import type { Plugin } from "vite";

import { ModuleFormat } from "#commands/build/format.ts";
import { nodeBuiltinsPlugin } from "#commands/build/node-builtins.ts";
import type { Vite } from "#shared/vite/own-vite.ts";

const VSCODE_MODULE = "vscode";
const LOADER_ID = "virtual:vscode-svelte/web-loader";
const RESOLVED_LOADER_ID = `\0${LOADER_ID}`;

function runtimeFile(file: string) {
  return fileURLToPath(new URL(`../../runtime/web/${file}`, import.meta.url)).replaceAll("\\", "/");
}

/** The Node modules the shared runtime names, each answered by its stand-in for a web worker. */
const SHIMS = [
  ["node:async_hooks", "shims/async-hooks.cjs"],
  ["node:fs", "shims/fs.cjs"],
  ["node:path", "shims/path.cjs"],
  ["node:perf_hooks", "shims/perf-hooks.cjs"],
  ["node:util", "shims/util.cjs"]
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

/** The extension's entry in `dev --web`: the web runtime, told where the bridge is. */
export function bundleLoader({ vite, root, url }: { vite: Vite; root: string; url: string }) {
  const source = [
    `import { createWebLoader } from ${JSON.stringify(runtimeFile("session.cjs"))};`,
    `export const { activate, deactivate } = createWebLoader({ url: ${JSON.stringify(url)} });`
  ].join("\n");
  return bundle({
    vite,
    root,
    entry: LOADER_ID,
    plugins: [
      {
        name: "vscode-svelte:web-loader",
        resolveId: id => (id === LOADER_ID ? RESOLVED_LOADER_ID : undefined),
        load: id => (id === RESOLVED_LOADER_ID ? source : undefined)
      }
    ],
    alias: Object.fromEntries(SHIMS.map(([name, file]) => [name, runtimeFile(file)]))
  });
}
