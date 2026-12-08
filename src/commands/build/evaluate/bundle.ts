// Runs a bundle of the declarations' build in this process: `vscode` is a stand-in inside it, as a CommonJS module, so
// an ES module's named imports of it read the stand-in too
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { compileFunction } from "node:vm";

import type { Plugin } from "vite";

import { ModuleFormat } from "#commands/build/format.ts";

const VSCODE_MODULE = "vscode";
const STAND_IN_ID = "\0vscode-svelte:vscode-stand-in";
/** The global the stand-in module reaches the stand-in by. */
const STAND_IN_GLOBAL = "vscodeSvelteStandIn";
const BUNDLE_FILE = "declarations.mjs";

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
  /** The file whose folder a CommonJS `require` resolves from. */
  from: string;
}

/** Runs the bundle and returns its exports. */
export async function runBundle({ code, format, from }: Bundle) {
  Object.assign(globalThis, { [STAND_IN_GLOBAL]: standIn() });

  if (format !== ModuleFormat.ES) {
    const bundle = {
      exports: {}
    };
    compileFunction(code, ["require", "module", "exports"])(createRequire(from), bundle, bundle.exports);
    return bundle.exports;
  }

  const folder = mkdtempSync(path.join(tmpdir(), "vscode-svelte-declarations-"));
  try {
    const file = path.join(folder, BUNDLE_FILE);
    writeFileSync(file, code);
    return await import(pathToFileURL(file).href);
  } finally {
    rmSync(folder, {
      recursive: true,
      force: true
    });
  }
}
