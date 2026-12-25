// What the server leaves to its host: the files that are no script it strips, and the imports that ask something of a
// file besides `?raw` and `?url`. Each is what `build` makes of it, except that an asset is its path on disk

import { readFile } from "node:fs/promises";
import path from "node:path";

import type * as viteTypes from "vite";

import { importFromFolder } from "#runtime/host/import-from-folder.ts";
import { tsconfigOf, tsconfigReader } from "#runtime/native/plugins/class-fields.ts";

import { COMMON_JS_EXTENSION } from "./evaluator/import-request.ts";
import { parsedJson } from "./evaluator/typed-imports.ts";

const BYTE_ORDER_MARK = /^\uFEFF/u;
const IDENTIFIER = /^[A-Za-z_$][\w$]*$/u;
const JSON_EXTENSION = ".json";
const STYLE_EXTENSION = ".css";
const WASM_EXTENSION = ".wasm";
/** The scripts the server does not strip itself. */
const TRANSPILED = new Set([".tsx", ".jsx", ".cts"]);
/** The import queries answered here. */
const ImportQuery = {
  INLINE: "inline",
  NO_INLINE: "no-inline",
  URL: "url",
  INIT: "init",
  WORKER: "worker",
  SHARED_WORKER: "sharedworker"
} as const;
/** The media types of a `?inline` data URL; any other file is bytes. */
const MEDIA_TYPES = new Map([
  [".svg", "image/svg+xml"],
  [".png", "image/png"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".gif", "image/gif"],
  [".webp", "image/webp"],
  [".ico", "image/x-icon"],
  [".woff", "font/woff"],
  [".woff2", "font/woff2"],
  [".txt", "text/plain"],
  [WASM_EXTENSION, "application/wasm"]
]);
const BYTES_TYPE = "application/octet-stream";

type Vite = typeof viteTypes;

function defaultExport(value: unknown) {
  return `export default ${JSON.stringify(value)};`;
}

/**
 * The JSON value as the default export, and a named export per key that can be one. The module parses the text again,
 * as in an object literal a `__proto__` key would set the prototype, and `-0` would lose its sign.
 */
function jsonModule({ id, source }: { id: string; source: string }) {
  const text = source.replace(BYTE_ORDER_MARK, "");
  const value = parsedJson({
    id,
    text
  });
  const keys = typeof value === "object" && value !== null && !Array.isArray(value) ? Object.keys(value) : [];
  const named = keys.flatMap((key, index) =>
    key !== "default" && IDENTIFIER.test(key)
      ? [`const named${index} = data[${JSON.stringify(key)}];`, `export { named${index} as ${JSON.stringify(key)} };`]
      : []
  );
  return [`const data = JSON.parse(${JSON.stringify(text)});`, "export default data;", ...named].join("\n");
}

/** A CommonJS file, which Node runs, anew for each version; the evaluator adds its members to the default export. */
function commonJsModule(id: string) {
  return [
    'import { createRequire } from "node:module";',
    `const require = createRequire(${JSON.stringify(id)});`,
    `const file = require.resolve(${JSON.stringify(id)});`,
    "delete require.cache[file];",
    "export default require(file);"
  ].join("\n");
}

/** `?init`: a function that instantiates the module, whose bytes it holds, as a web worker has no file system. */
async function wasmModule(file: string) {
  const bytes = (await readFile(file)).toString("base64");
  return [
    `const bytes = Uint8Array.from(atob(${JSON.stringify(bytes)}), character => character.charCodeAt(0));`,
    "export default async imports => (await WebAssembly.instantiate(bytes, imports)).instance;"
  ].join("\n");
}

async function queriedModule({ file, query, source }: { file: string; query: string; source: string }) {
  const parameters = new URLSearchParams(query);
  const isWorker = parameters.has(ImportQuery.WORKER) || parameters.has(ImportQuery.SHARED_WORKER);
  if (isWorker) {
    const name = path.basename(file).split(".")[0];
    throw new Error(`${file}?${query}: a host module starts a worker from the entrypoint ${name}.worker.ts`);
  }

  if (parameters.has(ImportQuery.INIT)) {
    return wasmModule(file);
  }

  const isPath = parameters.has(ImportQuery.URL) || parameters.has(ImportQuery.NO_INLINE);
  if (isPath) {
    return defaultExport(file);
  }

  if (!parameters.has(ImportQuery.INLINE)) {
    throw new Error(`${file}?${query} cannot be imported by a host module`);
  }

  const extension = path.extname(file);
  if (extension === STYLE_EXTENSION) {
    return defaultExport(source);
  }

  const type = MEDIA_TYPES.get(extension) ?? BYTES_TYPE;
  return defaultExport(`data:${type};base64,${(await readFile(file)).toString("base64")}`);
}

/**
 * The ESM an import of a module runs.
 * @param module - `id` is the file, with the query it was asked
 * with.
 */
export async function compileModule({
  id,
  source,
  packageFolder
}: {
  id: string;
  source: string;
  packageFolder: string;
}) {
  const start = id.indexOf("?");
  if (start >= 0) {
    return queriedModule({
      file: id.slice(0, start),
      query: id.slice(start + 1),
      source
    });
  }

  const extension = path.extname(id);
  if (extension === JSON_EXTENSION) {
    return jsonModule({
      id,
      source
    });
  }

  if (extension === COMMON_JS_EXTENSION) {
    return commonJsModule(id);
  }

  // A stylesheet imported for its effect does nothing in an extension host
  if (extension === STYLE_EXTENSION) {
    return "export {};";
  }

  const vite: Vite = await importFromFolder({
    specifier: "vite",
    folder: packageFolder
  });
  if (TRANSPILED.has(extension)) {
    const { code, map } = await vite.transformWithOxc(source, id, {
      tsconfig: tsconfigOf({
        reader: await tsconfigReader(packageFolder),
        file: id
      })
    });
    const encoded = Buffer.from(JSON.stringify(map)).toString("base64");
    return `${code}\n//# sourceMappingURL=data:application/json;base64,${encoded}`;
  }

  const { assetsInclude } = await vite.resolveConfig(
    {
      configFile: false,
      logLevel: "silent"
    },
    "serve"
  );
  if (assetsInclude(id)) {
    return defaultExport(id);
  }

  const wasmHint = extension === WASM_EXTENSION ? ": import it with ?init or ?url" : "";
  throw new Error(`${id} cannot be imported by a host module${wasmHint}`);
}
