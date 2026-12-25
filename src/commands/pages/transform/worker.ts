// A worker of a page in development: `import Ping from "./ping.ts?worker"`, `?sharedworker`, and with `&url` its URL.
// `vscode-web` serves modules for a page's hot swaps, which a worker has none of, so the worker is bundled into one
// module, with its dynamic imports, and started from a `blob:` URL: the server's origin is not the page's. Everything
// it is made of is an input, so an edit of any makes it anew. The JavaScript it uses that the oldest VS Code of the
// extension lacks goes ahead of it, as in a build, and each part asks first whether the window has it.
import { existsSync } from "node:fs";
import path from "node:path";

import type { Alias, ESTree, Plugin } from "vite";

import { pageWorkers } from "#commands/build/pages/workers.ts";
import { scriptPolyfills } from "#commands/build/polyfills/plugin.ts";
import { createPolyfills, ofPageWorker } from "#commands/build/polyfills/polyfills.ts";
import { classFields } from "#runtime/native/plugins/class-fields.ts";
import { slashed, splitQuery } from "#runtime/native/plugins/compile-parts/module-ids.ts";
import { importAttributes, importedFileOf } from "#shared/vite/import-attributes.ts";
import { importOwnVite } from "#shared/vite/own-vite.ts";
import type { Vite } from "#shared/vite/own-vite.ts";
import { sourceIn, WORKER_BASE_NAME, workerUrlCode } from "#shared/vite/worker-urls.ts";

import { WORKER_ADDRESS } from "./worker-starts.ts";

/** Where `vscode-web` serves every file of the project, by its path. */
const SERVED_FILES = "/@file/";

interface Range {
  start: number;
  end: number;
}

/** What takes the files a worker is made of. */
type FileRecorder = (file: string) => void;

/** Records every file of a worker as it is read, so one that does not compile too. */
function recordFiles(record: FileRecorder) {
  return {
    name: "vscode-svelte:worker-files",
    enforce: "pre",
    transform(_, id) {
      const [file = ""] = splitQuery(importedFileOf(id));
      if (existsSync(file)) {
        record(slashed(file));
      }
    }
  } satisfies Plugin;
}

/**
 * Has each module of a worker read its `import.meta.url` as the server's address of its file, but for a file that it
 * names by `new URL("./x.txt", import.meta.url)`: Vite puts that into the worker, as in a build. Since VS Code 1.149 a
 * worker waits 30 seconds for what it asks of the server.
 */
function ownUrls({ vite, record }: { vite: Vite; record: FileRecorder }) {
  return {
    // After TypeScript's types are gone, and before Vite makes assets of `new URL(…, import.meta.url)`
    name: "vscode-svelte:worker-urls",
    transform(code, id) {
      const [file = ""] = splitQuery(importedFileOf(id));
      const isOwnAddressed = code.includes("import.meta") && existsSync(file);
      if (!isOwnAddressed) {
        return undefined;
      }

      const urls: Range[] = [];
      /** The addresses of files that are put into the worker, by where they start. */
      const bundled: Range[] = [];

      function visitNew(node: ESTree.NewExpression) {
        const source = sourceIn(node);
        const asset = source === undefined ? undefined : path.resolve(path.dirname(file), source);
        if (asset !== undefined && existsSync(asset)) {
          record(slashed(asset));
          bundled.push(node);
        }
      }

      function visitMember({ object, property, start, end }: ESTree.MemberExpression) {
        const isUrl = object.type === "MetaProperty" && property.type === "Identifier" && property.name === "url";
        const isBundled = bundled.some(range => range.start < start && end < range.end);
        if (isUrl && !isBundled) {
          urls.push({
            start,
            end
          });
        }
      }

      new vite.Visitor({
        MemberExpression: visitMember,
        NewExpression: visitNew
      }).visit(this.parse(code));
      const own = `(${WORKER_BASE_NAME} + ${JSON.stringify(encodeURI(slashed(file)))})`;
      return {
        code: urls.reduceRight((text, { start, end }) => text.slice(0, start) + own + text.slice(end), code),
        map: null
      };
    }
  } satisfies Plugin;
}

interface Asked {
  /** The module as it was imported, with its query. */
  id: string;
  /** The extension folder, whose Vite runs. */
  root: string;
  /** The pages' folder, the root of their Vite config. */
  folder: string;
  configFile: string | undefined;
  aliases: readonly Alias[];
  /** Whether the project wants any. */
  polyfills: boolean;
}

interface Bundling extends Omit<Asked, "id"> {
  vite: Vite;
  file: string;
  record: FileRecorder;
}

/** The worker as one script. */
async function bundle({ vite, file, root, folder, configFile, aliases, polyfills, record }: Bundling) {
  const lacked = ofPageWorker(
    createPolyfills({
      root,
      config: {
        polyfills
      }
    })
  );

  /** Those of the worker, and of each that it starts, which is text in its script. */
  function plugins() {
    return [
      recordFiles(record),
      importAttributes({ isPage: false }),
      pageWorkers({
        vite,
        base: WORKER_BASE_NAME,
        isNested: true
      }),
      ownUrls({
        vite,
        record
      }),
      scriptPolyfills(lacked),
      classFields({
        vite,
        viteFolder: root
      })
    ];
  }

  const built = await vite.build({
    root: folder,
    configFile: configFile ?? false,
    mode: "development",
    logLevel: "silent",
    define: {
      "process.env.NODE_ENV": JSON.stringify("development")
    },
    resolve: {
      alias: [...aliases]
    },
    plugins: plugins(),
    worker: {
      format: "es",
      plugins,
      rolldownOptions: {
        output: {
          codeSplitting: false
        }
      }
    },
    build: {
      write: false,
      minify: false,
      sourcemap: "inline",
      // The page's engine is the worker's, and it runs what the source says
      target: "esnext",
      copyPublicDir: false,
      lib: {
        entry: file,
        formats: ["es"]
      },
      rolldownOptions: {
        output: {
          codeSplitting: false
        }
      }
    }
  });
  const [result] = [built].flat();
  const chunk = result && "output" in result ? result.output[0] : undefined;
  if (!chunk) {
    throw new Error(`${file} bundled to nothing`);
  }

  return chunk.code;
}

/** The module of `?worker` or `?sharedworker`, or with `&url` one that asks for the URL in another way. */
function moduleOfUrl({ file, parameters }: { file: string; parameters: URLSearchParams }) {
  const address = JSON.stringify(`./${path.posix.basename(file)}${WORKER_ADDRESS}`);
  if (parameters.has("url")) {
    return `export { default } from ${address};`;
  }

  const kind = parameters.has("sharedworker") ? "SharedWorker" : "Worker";
  return [
    `import url from ${address};`,
    `export default function (options) { return new ${kind}(url, { ...options, type: "module" }); }`
  ].join("\n");
}

/**
 * The module of a `?worker` or `?sharedworker` import, or why there is none, and the files it was made from;
 * `undefined` for any other module. Every import of a worker ends at the one that holds its URL, by which a page finds
 * a shared worker again.
 */
export async function workerModule({ id, ...parts }: Asked) {
  const [file, query] = splitQuery(id);
  const parameters = new URLSearchParams(query);
  const isWorker = parameters.has("sharedworker") || parameters.has("worker");
  if (!isWorker) {
    return undefined;
  }

  if (id !== file + WORKER_ADDRESS) {
    return {
      code: moduleOfUrl({
        file: slashed(file),
        parameters
      }),
      inputs: []
    };
  }

  const inputs = new Set<string>();
  try {
    const code = await bundle({
      ...parts,
      vite: await importOwnVite(parts.root),
      file,
      record: input => inputs.add(input)
    });
    const url = workerUrlCode({
      base: `new URL("${SERVED_FILES}", import.meta.url).href`,
      script: JSON.stringify(code)
    });
    return {
      code: `export default ${url};`,
      inputs: [...inputs]
    };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : String(error),
      inputs: [...inputs]
    };
  }
}
