// Builds a small extension and runs its bundles as each extension host does, for the tests of the build
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { mock } from "node:test";
import type { TestContext } from "node:test";
import { pathToFileURL } from "node:url";
import { createContext, runInContext } from "node:vm";

import * as z from "zod";

import { buildExtension } from "#commands/build/build.ts";
import { devConfigSchema } from "#shared/config.ts";

const MANIFEST = {
  name: "fixture",
  publisher: "test",
  version: "0.0.1",
  type: "module",
  main: "dist/extension.cjs",
  browser: "dist/web/extension.cjs",
  engines: {
    vscode: "^1.105.0"
  }
};
/** Where the module of `vscode` finds the stand-in. */
const STAND_IN_GLOBAL = "vscodeSvelteBuiltVscode";
const STAND_IN_URL = "vscode-stand-in:";
/** The bundler may still hold a file as a test ends. */
const REMOVE_RETRIES = 5;

/** What {@link extensionFixture} writes. */
interface Fixture {
  context: TestContext;
  /** Each file's text by its path from the extension folder. */
  files: Readonly<Record<string, string>>;
  /** Added to the manifest; `undefined` takes a field out. */
  manifest?: Readonly<Record<string, unknown>>;
}

/** Writes an extension with a bundle for each extension host to a folder that the test's end removes. */
export function extensionFixture({ context, files, manifest = {} }: Fixture) {
  const root = mkdtempSync(path.join(tmpdir(), "vscode-svelte-build-"));
  context.after(() =>
    rmSync(root, {
      recursive: true,
      force: true,
      maxRetries: REMOVE_RETRIES
    })
  );
  const all = {
    "package.json": JSON.stringify({
      ...MANIFEST,
      ...manifest
    }),
    ...files
  };
  for (const [file, content] of Object.entries(all)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }
  return root;
}

/** Builds the extension in `root`, with what the framework adds by itself left out. */
export function buildFixture({ root, config = {} }: { root: string; config?: object }) {
  return buildExtension({
    root,
    config: devConfigSchema.parse({
      cssKeywords: false,
      htmlAttributes: false,
      ...config
    })
  });
}

/** Anything read, called or constructed on it is itself. */
function vscodeStandIn() {
  const proxy: object = new Proxy(function () {}, {
    get(target, key) {
      if (key === "then" || key === "__esModule") {
        return undefined;
      }

      return key === "prototype" ? target.prototype : proxy;
    },
    apply: () => proxy,
    construct: () => proxy
  });
  return Object.create(proxy);
}

const extensionSchema = z.looseObject({
  activate: z.custom<(context: object) => Promise<unknown>>(value => typeof value === "function")
});

/** What a bundle's `activate` answered, and what it logged as an error. */
async function activated({ exports, errors }: { exports: unknown; errors: unknown[][] }) {
  const { activate } = extensionSchema.parse(exports);
  const value: unknown = await activate({ subscriptions: [] });
  return {
    value,
    errors: errors.map(parts => parts.map(String).join(" "))
  };
}

/** Answers `vscode` to `require` and to `import`, as the Node extension host does. */
const VSCODE_MODULES = {
  commonjs: `module.exports = globalThis.${STAND_IN_GLOBAL};`,
  module: [
    `const vscode = globalThis.${STAND_IN_GLOBAL};`,
    "export default vscode;",
    "export const { commands, l10n, languages, Uri, window, workspace } = vscode;"
  ].join("\n")
} as const;

/** Has `vscode` resolve in this process until the hooks leave. */
function answerVscode() {
  Object.assign(globalThis, { [STAND_IN_GLOBAL]: vscodeStandIn() });
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (specifier !== "vscode") {
        return next(specifier, context);
      }

      const format = context.conditions.includes("require") ? "commonjs" : "module";
      return {
        url: `${STAND_IN_URL}${format}`,
        format,
        shortCircuit: true
      };
    },
    load(url, context, next) {
      const format = url.startsWith(STAND_IN_URL) ? url.slice(STAND_IN_URL.length) : undefined;
      return format === "commonjs" || format === "module"
        ? {
            format,
            source: VSCODE_MODULES[format],
            shortCircuit: true
          }
        : next(url, context);
    }
  });
  return hooks;
}

/** Runs the Node extension host's bundle, CommonJS or an ES module, and returns what `activate` did. */
export async function activateInNode({ root, file = MANIFEST.main }: { root: string; file?: string }) {
  const errors: unknown[][] = [];
  const logged = mock.method(console, "error", (...parts: unknown[]) => {
    errors.push(parts);
  });
  const hooks = answerVscode();
  try {
    return await activated({
      exports: await import(pathToFileURL(path.join(root, file)).href),
      errors
    });
  } finally {
    hooks.deregister();
    logged.mock.restore();
  }
}

/** Runs the web extension host's bundle in a realm without anything of Node, `vscode` the only module there is. */
export async function activateInWeb(root: string) {
  const errors: unknown[][] = [];
  const module = {
    exports: {}
  };
  const vscode = vscodeStandIn();
  const realm = createContext({
    module,
    exports: module.exports,
    require(id: string) {
      if (id !== "vscode") {
        throw new Error(`the web bundle requires ${id}`);
      }

      return vscode;
    },
    console: {
      error: (...parts: unknown[]) => errors.push(parts)
    },
    setTimeout,
    clearTimeout,
    URL,
    TextDecoder
  });
  // As VS Code runs it: a function of its own, around the file's text
  runInContext(`(function () {${readFileSync(path.join(root, MANIFEST.browser), "utf8")}\n})()`, realm);
  const { value, errors: logged } = await activated({
    exports: module.exports,
    errors
  });
  return {
    // What the realm made has its prototypes, which no comparison of a test expects
    value: structuredClone(value),
    errors: logged
  };
}
