// Class fields as JavaScript has them, which the server gives every module. Vite's TypeScript step takes a
// `tsconfig.json` that names no `target` for one of TypeScript 5: it drops a field with no value and assigns the others.
// A `tsconfig.json` on disk outweighs every option of that step, so it is read here and handed over with what it lacks

import { createRequire } from "node:module";
import path from "node:path";

import type { Plugin } from "vite";

import { importFromFolder } from "#runtime/host/import-from-folder.ts";
import { slashed, splitQuery } from "#runtime/native/plugins/compile-parts/module-ids.ts";

import type { Vite } from "./compile-parts/container.ts";

/** The files whose types this takes off in place of Vite, which goes by the name before the query too. */
const TYPESCRIPT = /\.m?ts(?:$|\?)/u;

/** The options that are of Vite's step and not of the transform it runs. */
const STEP_OPTIONS = new Set(["include", "exclude", "jsxInject", "jsxRefreshInclude", "jsxRefreshExclude"]);

interface CompilerOptions {
  target?: string;
  useDefineForClassFields?: boolean;
}

/** Has every file follow the one `tsconfig.json` at a path, which it reads once. */
type TsconfigCache = new (tsconfigFile: string) => object;

/** What is used of `rolldown/experimental`, a package of Vite's own. */
export interface TsconfigReader extends Record<"TsconfigCache", TsconfigCache> {
  /** The `tsconfig.json` that applies to a file, with what it extends. */
  resolveTsconfig: (
    file: string,
    cache?: object
  ) => {
    tsconfig: {
      compilerOptions?: CompilerOptions;
    };
  } | null;
}

/** Where {@link TsconfigReader} is, for a module of Vite's. */
export const TSCONFIG_READER = "rolldown/experimental";

/**
 * The `tsconfig` option of a transform of `file`. A `target` or `useDefineForClassFields` that the project wrote counts
 * as it does for TypeScript. `configured` is the `tsconfig` of the Vite config, which stands for the nearest one.
 */
export function tsconfigOf({
  reader,
  file,
  configured
}: {
  reader: TsconfigReader;
  file: string;
  configured?: string | undefined;
}) {
  const found = reader.resolveTsconfig(
    file,
    configured === undefined ? undefined : new reader.TsconfigCache(configured)
  );
  if (!found) {
    return false;
  }

  const { compilerOptions = {} } = found.tsconfig;
  const isDecided = compilerOptions.target !== undefined || compilerOptions.useDefineForClassFields !== undefined;
  return {
    compilerOptions: isDecided
      ? compilerOptions
      : {
          ...compilerOptions,
          useDefineForClassFields: true
        }
  };
}

/** The reader that the Vite installed for the package in `folder` brings. */
export async function tsconfigReader(folder: string) {
  const viteFile = createRequire(path.join(folder, "package.json")).resolve("vite");
  const reader: TsconfigReader = await importFromFolder({
    specifier: TSCONFIG_READER,
    folder: path.dirname(viteFile)
  });
  return reader;
}

/**
 * Takes the types off a project's modules in place of Vite's own step, whose other options stay in force. It stands
 * last of the plugins before Vite's, where that step is.
 */
export function classFields({ vite, viteFolder }: { vite: Vite; viteFolder: string }) {
  let options: Parameters<Vite["transformWithOxc"]>[2] = {};
  let configured: string | undefined;
  /** Whether Vite's step would take the types off a module. */
  let isTaken: ReturnType<Vite["createFilter"]> | undefined;
  let reading: ReturnType<typeof tsconfigReader> | undefined;
  return {
    name: "vscode-svelte:class-fields",
    enforce: "pre",
    config({ oxc }) {
      // Whoever turns the step off has another one
      return oxc === false
        ? null
        : {
            oxc: {
              exclude: [TYPESCRIPT]
            }
          };
    },
    configResolved({ oxc, tsconfig }) {
      configured = tsconfig;

      // A plugin that comes later may have turned it off too
      if (oxc === false) {
        isTaken = undefined;
        return;
      }

      isTaken = vite.createFilter(
        oxc.include,
        [oxc.exclude ?? []].flat().filter(pattern => pattern !== TYPESCRIPT)
      );
      options = Object.fromEntries(Object.entries(oxc).filter(([name]) => !STEP_OPTIONS.has(name)));
    },
    transform: {
      filter: {
        id: TYPESCRIPT
      },
      async handler(code, id) {
        const [file = id] = splitQuery(id);
        const isLeft = !isTaken?.(id) && !isTaken?.(file);
        if (isLeft) {
          return undefined;
        }

        reading ??= tsconfigReader(viteFolder);
        const { code: compiled, map } = await vite.transformWithOxc(code, id, {
          ...options,
          sourcemap: true,
          tsconfig: tsconfigOf({
            reader: await reading,
            file: slashed(file),
            configured
          })
        });
        return {
          code: compiled,
          map: map ?? null,
          moduleType: "js"
        };
      }
    }
  } satisfies Plugin;
}
