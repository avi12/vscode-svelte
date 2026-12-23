// Runs a bundle of the declarations' build in this process: `vscode` is a stand-in inside it, as a CommonJS module, so
// an ES module's named imports of it read the stand-in too
import { createRequire, registerHooks } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

import type { Plugin } from "vite";

import { ModuleFormat } from "#commands/build/format.ts";

const VSCODE_MODULE = "vscode";
const STAND_IN_ID = "\0vscode-svelte:vscode-stand-in";
/** The global the stand-in module reaches the stand-in by. */
const STAND_IN_GLOBAL = "vscodeSvelteStandIn";
const BUNDLE_NAME = "vscode-svelte-declarations";

/** Anything read, called or constructed on `vscode` is itself. */
function standIn() {
  const proxy: object = new Proxy(function () {}, {
    get(target, key) {
      // A promise of nothing: awaiting the stand-in goes on
      if (key === "then") {
        return undefined;
      }

      if (key === Symbol.toPrimitive) {
        return () => "";
      }

      return key === "prototype" ? target.prototype : proxy;
    },
    apply: () => proxy,
    construct: () => proxy
  });
  return proxy;
}

/** Puts a stand-in for `vscode` inside the bundle. */
export function standInPlugin() {
  return {
    name: "vscode-svelte:vscode-stand-in",
    enforce: "pre",
    resolveId: id => (id === VSCODE_MODULE ? STAND_IN_ID : undefined),
    // The bundler's interop copies a module's own keys but keeps its prototype, so the stand-in is the prototype
    load: id => (id === STAND_IN_ID ? `module.exports = Object.create(globalThis.${STAND_IN_GLOBAL});` : undefined)
  } satisfies Plugin;
}

/** What {@link runBundle} runs. */
interface Bundle {
  code: string;
  format: ModuleFormat;
  /** The file in whose place it runs: what it imports, and `__dirname`, go from that folder. */
  from: string;
}

let runs = 0;

/**
 * Runs the bundle and returns its exports. Node loads it as a file of the folder of `from`, which is never written, so
 * `import()`, `require` and `__filename` are there as in any module.
 */
export async function runBundle({ code, format, from }: Bundle) {
  Object.assign(globalThis, { [STAND_IN_GLOBAL]: standIn() });
  const isEsModule = format === ModuleFormat.ES;
  runs++;
  const file = path.join(path.dirname(from), `${BUNDLE_NAME}-${runs}.${isEsModule ? "mjs" : "cjs"}`);
  const url = pathToFileURL(file).href;
  const hooks = registerHooks({
    resolve: (specifier, context, next) =>
      specifier === url
        ? {
            url,
            shortCircuit: true
          }
        : next(specifier, context),
    load: (loaded, context, next) =>
      loaded === url
        ? {
            format: isEsModule ? "module" : "commonjs",
            source: code,
            shortCircuit: true
          }
        : next(loaded, context)
  });
  try {
    if (isEsModule) {
      return await import(url);
    }

    const load = createRequire(from);
    const exported: unknown = load(url);
    // `dev` runs one after each edit
    delete load.cache[file];
    return exported;
  } finally {
    hooks.deregister();
  }
}
