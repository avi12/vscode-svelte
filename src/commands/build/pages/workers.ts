// A worker of a built page. A webview's page and its files have two origins, and a browser starts a worker of its own
// origin alone. Nor may a worker load one of those files: since VS Code 1.149 its requests reach no webview, in a shared
// worker they never did. So a worker is one script that needs no other file, which the page loads as text and starts
// from a `blob:` URL, as in development
import { createHash } from "node:crypto";
import path from "node:path";

import type { ESTree, Plugin, Rolldown } from "vite";

import type { Vite } from "#shared/vite/own-vite.ts";
import { withWorkerUrls, WORKER_BASE_NAME, workerUrlCode } from "#shared/vite/worker-urls.ts";

import { fileOfModule } from "./stylesheet.ts";

const WORKER_QUERY = /[?&](?:worker|sharedworker)(?:&|$)/u;
const STARTS_WORKER = /\b(?:Worker|SharedWorker|startWorker)\b[^]*\bimport\.meta\.url\b/u;
const MODULE_URL = "import.meta.url";
/** What a module asks for the URL of a worker by; every import of one ends at it, so a worker has one. */
const URL_QUERY = "?worker&url";
/** What Vite answers with a module that holds the worker's script, and which no author writes. */
const SCRIPT_QUERY = "?worker&inline&vscode-svelte";
/** The name of that script in there. */
const SCRIPT_NAME = "jsContent";
const HASH_LENGTH = 8;

/** The module that `import Name from "./x.ts?worker"` gives: a class of that worker. */
function workerClass({ file, constructor }: { file: string; constructor: string }) {
  return [
    `import url from ${JSON.stringify(file + URL_QUERY)};`,
    `export default function (options) { return new ${constructor}(url, { ...options, type: "module" }); }`,
    ""
  ].join("\n");
}

/** The script in what Vite made of a worker's file; none for the worker that starts itself, which has its own URL. */
function scriptIn({ body }: ESTree.Program) {
  const script = body
    .filter(statement => statement.type === "VariableDeclaration")
    .flatMap(({ declarations }) => declarations)
    .find(({ id }) => id.type === "Identifier" && id.name === SCRIPT_NAME)?.init;
  return script?.type === "Literal" && typeof script.value === "string" ? script.value : undefined;
}

/** What {@link workerScript} bundles. */
interface WorkerFile {
  context: Rolldown.PluginContext;
  file: string;
}

/** The worker as one script, bundled by Vite with the plugins of `worker.plugins`. */
async function workerScript({ context, file }: WorkerFile) {
  const { code } = await context.load({ id: file + SCRIPT_QUERY });
  return code === null ? undefined : scriptIn(context.parse(code));
}

/** What {@link pageWorkers} is given. */
interface PageWorkers {
  vite: Vite;
  /** The code of the address that the files of a worker are below, in the module that starts it. */
  base?: string;
  /** Whether this is among the plugins of a worker, which can import no file. */
  isNested?: boolean;
}

/**
 * Has every worker of a page bundled and started where a webview allows it: `import X from "./x.ts?worker"` (or
 * `?sharedworker`), and `new URL("./x.ts", import.meta.url)` within `startWorker(…)`, `new Worker(…)` or
 * `new SharedWorker(…)`. All of them run as modules, and `&inline` changes nothing. A page's worker is text in a script
 * of its own, which the page's import; one that a worker starts is text in that worker.
 */
export function pageWorkers({ vite, base = MODULE_URL, isNested = false }: PageWorkers) {
  const scripts = new Set<string>();
  return [
    {
      name: "vscode-svelte:page-workers",
      enforce: "pre",
      resolveId: {
        // Not of a module, which would find a file beside itself
        filter: {
          id: /^\.\/.+\.js$/u
        },
        handler(id) {
          return scripts.has(id)
            ? {
                id,
                external: true,
                moduleSideEffects: false
              }
            : undefined;
        }
      },
      load: {
        filter: {
          id: WORKER_QUERY
        },
        async handler(id) {
          const file = fileOfModule(id);
          if (id === file + SCRIPT_QUERY) {
            return undefined;
          }

          const parameters = new URLSearchParams(id.slice(file.length));
          if (!parameters.has("url")) {
            return {
              code: workerClass({
                file,
                constructor: parameters.has("sharedworker") ? "SharedWorker" : "Worker"
              }),
              moduleType: "js"
            };
          }

          if (id !== file + URL_QUERY) {
            return {
              code: `export { default } from ${JSON.stringify(file + URL_QUERY)};`,
              moduleType: "js"
            };
          }

          const script = await workerScript({
            context: this,
            file
          });
          if (script === undefined) {
            return {
              code: "export default self.location.href;",
              moduleType: "js"
            };
          }

          const text = JSON.stringify(script);
          if (isNested) {
            return {
              code: `export default ${workerUrlCode({
                base,
                script: text
              })};`,
              moduleType: "js"
            };
          }

          const hash = createHash("sha256").update(script).digest("hex").slice(0, HASH_LENGTH);
          const fileName = `${path.parse(file).name}-${hash}.js`;
          this.emitFile({
            type: "asset",
            fileName,
            source: `export default ${text};\n`
          });
          scripts.add(`./${fileName}`);
          return {
            code: [
              `import script from ${JSON.stringify(`./${fileName}`)};`,
              `export default ${workerUrlCode({
                base,
                script: "script"
              })};`
            ].join("\n"),
            moduleType: "js"
          };
        }
      },
      generateBundle(_options, bundle) {
        // The scripts are at the root of the output, where the config may have put none of the chunks that import one
        for (const chunk of Object.values(bundle)) {
          const isBelow = chunk.type === "chunk" && chunk.fileName.includes("/");
          if (!isBelow) {
            continue;
          }

          const root = path.posix.relative(path.posix.dirname(chunk.fileName), "");
          for (const script of chunk.imports.filter(imported => scripts.has(imported))) {
            chunk.code = chunk.code.replace(script, path.posix.join(root, script));
          }
        }
      }
    },
    {
      // Between the compilers, after which the module is JavaScript, and Vite's own handling of `new Worker(…)`
      name: "vscode-svelte:page-worker-urls",
      transform: {
        filter: {
          code: STARTS_WORKER
        },
        async handler(code, id) {
          const started = withWorkerUrls({
            vite,
            code,
            program: this.parse(code)
          });
          if (started.names.size === 0) {
            return undefined;
          }

          const imports = await Promise.all(
            [...started.names].map(async ([source, name]) => {
              // As in any `new URL`, `x.ts` is beside the module unless it is an alias
              const isPath = source.startsWith(".") || (await this.resolve(source, id)) !== null;
              const file = isPath ? source : `./${source}`;
              return `import ${name} from ${JSON.stringify(file + URL_QUERY)};`;
            })
          );
          // At the end, so no line moves
          return {
            code: [started.code, ...imports, ""].join("\n"),
            map: null
          };
        }
      }
    }
  ] satisfies Plugin[];
}

/** Has a page's worker be one script, for the plugins of the workers: see the top of this file. */
export function standaloneWorker(vite: Vite) {
  return {
    name: "vscode-svelte:standalone-worker",
    configResolved(config) {
      const { client, ...others } = config.environments;
      if (client) {
        // A copy, as the pages share the settings
        Object.assign(config, {
          environments: {
            ...others,
            client: {
              ...client,
              build: {
                ...client.build,
                assetsInlineLimit: () => true
              }
            }
          }
        });
      }
    },
    outputOptions(options) {
      return {
        ...options,
        codeSplitting: false,
        // A `blob:` URL has no neighbour for a map to be in
        ...(options.sourcemap === true ? { sourcemap: "inline" } : {})
      };
    },
    // Once Vite has written the addresses of what it did not inline
    generateBundle(_options, bundle) {
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== "chunk" || !chunk.code.includes(MODULE_URL)) {
          continue;
        }

        const starts: number[] = [];

        function visitMember({ object, property, start }: ESTree.MemberExpression) {
          const isUrl = object.type === "MetaProperty" && property.type === "Identifier" && property.name === "url";
          if (isUrl) {
            starts.push(start);
          }
        }

        new vite.Visitor({ MemberExpression: visitMember }).visit(this.parse(chunk.code));
        // Both names are of one length, so the source map holds
        chunk.code = starts.reduce(
          (code, start) => code.slice(0, start) + WORKER_BASE_NAME + code.slice(start + MODULE_URL.length),
          chunk.code
        );
      }
    }
  } satisfies Plugin;
}
