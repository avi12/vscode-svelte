// Adds the polyfills to a bundle once it is finished: only then is what nothing uses gone, and a bundle that needs none
// stays as it was, to the byte
import path from "node:path";

import type { BuildEnvironmentOptions, Plugin, Rolldown } from "vite";

import { ModuleFormat } from "#commands/build/format.ts";
import { ANY_ENGINE, installerOf, Realm } from "#es/catalog.ts";
import type { Polyfill } from "#es/catalog.ts";
import { installPolyfills } from "#runtime/native/polyfills/polyfills.ts";

import { bundlePolyfills, scriptFileOf } from "./bundle.ts";
import type { BuildTarget } from "./bundle.ts";
import { instantPolyfill, instantTransform } from "./instant.ts";
import { noticeOf } from "./notices.ts";
import { globalsFor, injectedGlobals, takeStock, targetOf, usedBy } from "./polyfills.ts";
import type { BundlePolyfills } from "./polyfills.ts";
import { prepend } from "./prelude.ts";

/** The files of a page's polyfills, each before the ending: `Temporal`, which a page waits for, has one of its own. */
const PageFile = {
  SMALL: "vscode-svelte-polyfills",
  AWAITED: "vscode-svelte-temporal"
} as const;

function chunksOf(bundle: Rolldown.OutputBundle) {
  return Object.values(bundle).filter(output => output.type === "chunk");
}

/** The chunks of each page: its entry and all that this loads, at once or later. */
function pagesOf(chunks: readonly Rolldown.OutputChunk[]) {
  const byName = new Map(chunks.map(chunk => [chunk.fileName, chunk]));
  return chunks
    .filter(({ isEntry }) => isEntry)
    .map(entry => {
      const reached = new Set([entry]);
      for (const { imports, dynamicImports } of reached) {
        for (const name of [...imports, ...dynamicImports]) {
          const chunk = byName.get(name);
          if (chunk) {
            reached.add(chunk);
          }
        }
      }
      return [...reached];
    });
}

/** Puts the licences of what the chunks hold by import ahead of them. */
function addNotices({ bundle, chunks }: { bundle: Rolldown.OutputBundle; chunks: readonly Rolldown.OutputChunk[] }) {
  for (const chunk of chunks) {
    const text = noticeOf(chunk.moduleIds);
    if (text !== "") {
      prepend({
        bundle,
        chunk,
        text
      });
    }
  }
}

function withNotice({ notice, code }: { notice: string; code: string }) {
  return notice === "" ? code : `${notice}\n${code}`;
}

/** Globals to take by import, each by its name: the file that has it, and what that exports it as. */
type Injected = Record<string, [string, string]>;

/** Tells the bundler of these, where the project's config has none of its own for them. */
function injecting({ globals, options }: { globals: Injected; options: Rolldown.RolldownOptions | undefined }) {
  return {
    transform: {
      inject: {
        ...globals,
        ...options?.transform?.inject
      }
    }
  };
}

/** The same, as what a plugin of the bundle itself adds to its config. */
function bundleInjecting({ globals, build }: { globals: Injected; build: BuildEnvironmentOptions | undefined }) {
  return {
    build: {
      rolldownOptions: injecting({
        globals,
        options: build?.rolldownOptions
      })
    }
  };
}

/**
 * For a bundle that this process runs itself, whatever it is: all that is small goes to the process, and what is large
 * to the bundle.
 */
export function runningPolyfills() {
  installPolyfills();
  return {
    name: "vscode-svelte:running-polyfills",
    config: ({ build }) =>
      bundleInjecting({
        globals: globalsFor({
          engine: ANY_ENGINE,
          realm: Realm.HOST
        }),
        build
      }),
    transform: instantTransform(
      instantPolyfill({
        engine: ANY_ENGINE,
        realm: Realm.HOST
      })
    )
  } satisfies Plugin;
}

/**
 * For a bundle that shares its globals with code of others, or that nothing can wait for: each chunk brings what it
 * uses, as a script ahead of it.
 */
export function scriptPolyfills(bundle: BundlePolyfills) {
  let target: BuildTarget = false;
  return {
    name: "vscode-svelte:script-polyfills",
    enforce: "post",
    config: ({ build }) =>
      bundleInjecting({
        globals: injectedGlobals(bundle),
        build
      }),
    configResolved({ build }) {
      ({ target } = build);
    },
    transform: instantTransform(bundle.polyfills.isEnabled ? instantPolyfill(targetOf(bundle)) : undefined),
    generateBundle: {
      order: "post",
      async handler(_options, output) {
        const chunks = chunksOf(output);
        const due = takeStock({
          ...bundle,
          chunks
        });
        addNotices({
          bundle: output,
          chunks
        });
        for (const chunk of chunks) {
          const used = usedBy({
            chunk,
            due
          });
          if (used.length > 0) {
            const { code, notice } = await scriptFileOf({
              source: installerOf(used),
              target
            });
            prepend({
              bundle: output,
              chunk,
              text: withNotice({
                notice,
                code: `${code};`
              })
            });
          }
        }
      }
    }
  } satisfies Plugin;
}

/** Has what a page's workers take by import be there for them; {@link scriptPolyfills} among their plugins does the rest. */
export function workerGlobals(bundle: BundlePolyfills) {
  return {
    name: "vscode-svelte:worker-globals",
    config: ({ worker }) => ({
      worker: {
        rolldownOptions: injecting({
          globals: injectedGlobals(bundle),
          options: worker?.rolldownOptions
        })
      }
    })
  } satisfies Plugin;
}

/** For the pages, each of which has a realm that is all its own. What they use is in files that the chunks import. */
export function pagePolyfills(bundle: BundlePolyfills) {
  let target: BuildTarget = false;
  return {
    name: "vscode-svelte:page-polyfills",
    enforce: "post",
    config: ({ build }) =>
      bundleInjecting({
        globals: injectedGlobals(bundle),
        build
      }),
    configResolved({ build }) {
      ({ target } = build);
    },
    generateBundle: {
      order: "post",
      async handler(_options, output) {
        const chunks = chunksOf(output);
        const due = takeStock({
          ...bundle,
          chunks,
          realms: pagesOf(chunks)
        });
        addNotices({
          bundle: output,
          chunks
        });
        const files = Object.entries(Object.groupBy(due, fileOf));
        if (files.length === 0) {
          return;
        }

        const written = await bundlePolyfills({
          entries: Object.fromEntries(files.map(([name, polyfills]) => [name, installerOf(polyfills)])),
          format: ModuleFormat.ES,
          target
        });
        for (const [fileName, { code, notice }] of written) {
          this.emitFile({
            type: "asset",
            fileName,
            source: withNotice({
              notice,
              code
            })
          });
        }

        // Each chunk that uses one, as a chunk beside it does not wait for what only the entry imports
        for (const chunk of chunks) {
          const names = new Set(
            usedBy({
              chunk,
              due
            }).map(fileOf)
          );
          if (names.size > 0) {
            prepend({
              bundle: output,
              chunk,
              text: [...names]
                .map(name => {
                  const specifier = specifierOf({
                    chunk,
                    file: `${name}.js`
                  });
                  return `import"${specifier}";`;
                })
                .join("")
            });
          }
        }
      }
    }
  } satisfies Plugin;
}

function fileOf({ isAsync = false }: Polyfill) {
  return isAsync ? PageFile.AWAITED : PageFile.SMALL;
}

/** How a chunk names a file of the output folder. */
function specifierOf({ chunk, file }: { chunk: Rolldown.OutputChunk; file: string }) {
  const relative = path.posix.relative(path.posix.dirname(chunk.fileName), file);
  return relative.startsWith(".") ? relative : `./${relative}`;
}
