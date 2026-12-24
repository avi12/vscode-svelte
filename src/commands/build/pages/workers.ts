// A worker of a built page. A webview's page and its files have two origins, and a browser starts a worker of its own
// origin alone, so what Vite writes for a worker (the URL of its file) is refused. Each starts from a `blob:` URL that
// imports its file instead, as `startWorker` does
import { fileURLToPath } from "node:url";

import type { Plugin } from "vite";

import type { Vite } from "#shared/vite/own-vite.ts";
import { withWorkerUrls, WORKER_URL_NAME } from "#shared/vite/worker-urls.ts";

import { fileOfModule } from "./stylesheet.ts";

/** The page's side of it, whose `workerUrl` gives that `blob:` URL. */
const RUNTIME = fileURLToPath(new URL("../../../webview/page/keep.ts", import.meta.url)).replaceAll("\\", "/");
const WORKER_QUERY = /[?&](?:worker|sharedworker)(?:&|$)/u;
const STARTS_WORKER = /\b(?:Worker|SharedWorker|startWorker)\b[^]*\bimport\.meta\.url\b/u;

/** The script that `import Name from "./x.ts?worker"` gives: a class of that worker. */
function workerClass({ file, constructor }: { file: string; constructor: string }) {
  return [
    `import { workerUrl } from ${JSON.stringify(RUNTIME)};`,
    `import url from ${JSON.stringify(`${file}?worker&url`)};`,
    `export default function (options) { return new ${constructor}(workerUrl(url), { ...options, type: "module" }); }`,
    ""
  ].join("\n");
}

/**
 * Has every worker of a page bundled and started where a webview allows it: `import X from "./x.ts?worker"` (or
 * `?sharedworker`), and `new URL("./x.ts", import.meta.url)` within `startWorker(…)`, `new Worker(…)` or
 * `new SharedWorker(…)`. All of them run as modules, from a file of their own: `&inline` changes nothing, as the package
 * ships that file, and an inline worker could load no other. Vite answers `?worker&url`.
 */
export function pageWorkers({ vite }: { vite: Vite }) {
  return [
    {
      name: "vscode-svelte:page-workers",
      enforce: "pre",
      load: {
        filter: {
          id: WORKER_QUERY
        },
        handler(id) {
          const parameters = new URLSearchParams(id.split("?")[1]);
          return parameters.has("url")
            ? undefined
            : {
                code: workerClass({
                  file: fileOfModule(id),
                  constructor: parameters.has("sharedworker") ? "SharedWorker" : "Worker"
                }),
                moduleType: "js"
              };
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
              return `import ${name} from ${JSON.stringify(`${file}?worker&url`)};`;
            })
          );
          // At the end, so no line moves
          return {
            code: [
              started.code,
              `import { workerUrl as ${WORKER_URL_NAME} } from ${JSON.stringify(RUNTIME)};`,
              ...imports,
              ""
            ].join("\n"),
            map: null
          };
        }
      }
    }
  ] satisfies Plugin[];
}
