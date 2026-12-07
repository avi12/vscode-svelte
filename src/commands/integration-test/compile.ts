// The tests' entry as the module a test extension host loads: TypeScript for the desktop, any source for the web
import path from "node:path";

import { ModuleFormat } from "#commands/build/format.ts";
import { nodeBuiltinsPlugin } from "#commands/build/node-builtins.ts";
import { loadConfig } from "#commands/load-config.ts";
import { HostTarget } from "#runtime/entrypoints/discover.cjs";
import type { Target } from "#runtime/entrypoints/discover.cjs";
import { rootAliases } from "#runtime/host/root-alias.cjs";
import { hostConfigFile } from "#shared/config.ts";
import { importHostVite } from "#shared/vite/own-vite.ts";

/** Where compiled tests go while they run: inside the extension folder, so they find its dependencies. */
export const COMPILED_TESTS_FOLDER = "out/vscode-svelte-tests";

/** What {@link compileTests} bundles. */
interface TestsSource {
  root: string;
  /** The tests' entry, absolute. */
  file: string;
  host: Target;
}

/** Bundles the tests' entry with the aliases of the host modules, and answers the CommonJS file written. */
export async function compileTests({ root, file, host }: TestsSource) {
  const config = await loadConfig(root);
  const vite = await importHostVite();
  const isNode = host === HostTarget.NODE;
  const folder = path.join(root, COMPILED_TESTS_FOLDER);
  const name = `${path.parse(file).name}.cjs`;
  await vite.build({
    root,
    configFile: hostConfigFile({
      root,
      config
    }),
    logLevel: "warn",
    resolve: {
      alias: rootAliases({
        root,
        isEnabled: config.rootAlias
      }),
      tsconfigPaths: true
    },
    // A web worker can load no file of a dependency; Node loads each from where it is installed
    ...(isNode
      ? {}
      : {
          plugins: [nodeBuiltinsPlugin(root)],
          ssr: {
            noExternal: true
          },
          define: {
            "process.env.NODE_ENV": JSON.stringify("development")
          }
        }),
    build: {
      ...(isNode
        ? { ssr: true }
        : {
            lib: {
              entry: file,
              formats: [ModuleFormat.CJS]
            }
          }),
      outDir: folder,
      emptyOutDir: false,
      copyPublicDir: false,
      minify: false,
      sourcemap: "inline",
      rollupOptions: {
        input: file,
        preserveEntrySignatures: "strict",
        external: ["vscode"],
        output: {
          format: ModuleFormat.CJS,
          entryFileNames: name,
          codeSplitting: false
        }
      }
    }
  });
  return path.join(folder, name);
}
