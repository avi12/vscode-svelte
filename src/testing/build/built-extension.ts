// Builds a small extension and runs its bundles as each extension host does, for the tests of the build
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";
import { compileFunction, createContext, runInContext } from "node:vm";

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

/** Runs the CommonJS bundle of the Node extension host, and returns what its one entrypoint's `activate` did. */
export function activateInNode({ root, file = MANIFEST.main }: { root: string; file?: string }) {
  const bundle = path.join(root, file);
  const errors: unknown[][] = [];
  const module = {
    exports: {}
  };
  const load = createRequire(bundle);
  const vscode = vscodeStandIn();
  compileFunction(
    readFileSync(bundle, "utf8"),
    ["require", "module", "exports", "__filename", "__dirname", "console"],
    { filename: bundle }
  )(
    (id: string) => (id === "vscode" ? vscode : load(id)),
    module,
    module.exports,
    bundle,
    path.dirname(bundle),
    {
      ...console,
      error: (...parts: unknown[]) => errors.push(parts)
    }
  );
  return activated({
    exports: module.exports,
    errors
  });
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
