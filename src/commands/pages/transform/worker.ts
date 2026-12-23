// A worker of a page in development: `import Ping from "./ping.ts?worker"`, `?sharedworker`, and with `&url` its URL.
// `vscode-web` serves modules for a page's hot swaps, which a worker has none of, so the worker is bundled into one
// module, with its dynamic imports, and started from a `blob:` URL: the server's origin is not the page's. Everything
// it is made of is an input, so an edit of any makes it anew.
import { existsSync } from "node:fs";

import type { Alias, ESTree, Plugin } from "vite";

import { slashed, splitQuery } from "#runtime/native/plugins/compile-parts/module-ids.ts";
import { importAttributes, importedFileOf } from "#shared/vite/import-attributes.ts";
import { importOwnVite } from "#shared/vite/own-vite.ts";
import type { Vite } from "#shared/vite/own-vite.ts";

/** Where `vscode-web` serves every file of the project, by its path. */
const SERVED_FILES = "/@file/";
/** What a bundled module finds that address by, in full: a `blob:` URL has no folder a relative one could start from. */
const FILES_NAME = "__vscodeSvelteFiles";

interface Range {
  start: number;
  end: number;
}

/** What takes the files a worker is made of. */
type FileRecorder = (file: string) => void;

/** Has each module of a worker read its `import.meta.url` as the server's address of its file, and records the file. */
function ownUrls({ vite, record }: { vite: Vite; record: FileRecorder }) {
  return {
    // After TypeScript's types are gone, and before Vite makes assets of `new URL(…, import.meta.url)`
    name: "vscode-svelte:worker-urls",
    transform(code, id) {
      const [file = ""] = splitQuery(importedFileOf(id));
      if (!existsSync(file)) {
        return undefined;
      }

      record(slashed(file));

      if (!code.includes("import.meta")) {
        return undefined;
      }

      const urls: Range[] = [];

      function visitMember({ object, property, start, end }: ESTree.MemberExpression) {
        const isUrl = object.type === "MetaProperty" && property.type === "Identifier" && property.name === "url";
        if (isUrl) {
          urls.push({
            start,
            end
          });
        }
      }

      new vite.Visitor({ MemberExpression: visitMember }).visit(this.parse(code));
      const own = `(${FILES_NAME} + ${JSON.stringify(encodeURI(slashed(file)))})`;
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
}

interface Bundling extends Pick<Asked, "folder" | "configFile" | "aliases"> {
  vite: Vite;
  file: string;
}

/** The worker as one script, and the files it is made of. */
async function bundle({ vite, file, folder, configFile, aliases }: Bundling) {
  const inputs = new Set<string>();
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
    plugins: [
      importAttributes({ isPage: false }),
      ownUrls({
        vite,
        record: input => inputs.add(input)
      })
    ],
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

  return {
    code: chunk.code,
    inputs: [...inputs]
  };
}

/**
 * The module of a `?worker` or `?sharedworker` import, and the files it was made from; `undefined` for any other
 * module.
 */
export async function workerModule({ id, root, ...parts }: Asked) {
  const [file, query] = splitQuery(id);
  const parameters = new URLSearchParams(query);
  const isShared = parameters.has("sharedworker");
  const isWorker = isShared || parameters.has("worker");
  if (!isWorker) {
    return undefined;
  }

  const { code, inputs } = await bundle({
    ...parts,
    vite: await importOwnVite(root),
    file
  });
  const kind = isShared ? "SharedWorker" : "Worker";
  const made = parameters.has("url")
    ? "export default url;"
    : `export default function (options) { return new ${kind}(url, { ...options, type: "module" }); }`;
  return {
    code: [
      `const files = JSON.stringify(new URL("${SERVED_FILES}", import.meta.url).href);`,
      // On the first line of the script, so its source map holds
      `const parts = [\`const ${FILES_NAME} = \${files}; \`, ${JSON.stringify(code)}];`,
      'const url = URL.createObjectURL(new Blob(parts, { type: "text/javascript" }));',
      made
    ].join("\n"),
    inputs
  };
}
