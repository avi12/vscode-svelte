// What a build adds to its bundles so that code runs on the oldest engine that `engines.vscode` allows, and what it
// could not add. The catalog of `src/es` knows what an engine lacks; this knows which engine runs which bundle
import type { Rolldown } from "vite";

import { ANY_ENGINE, importedGlobalsFor, namesIn, polyfillsFor, Realm } from "#es/catalog.ts";
import type { Polyfill } from "#es/catalog.ts";
import { POLYFILL_PACKAGE } from "#es/polyfills.ts";
import type { DevConfig } from "#shared/config.ts";
import { oldestEnginesOf } from "#shared/engines/oldest-engines.ts";
import type { OldestEngines } from "#shared/engines/oldest-engines.ts";

import { instantPolyfill } from "./instant.ts";
import { missingIn } from "./missing.ts";

/** What runs a bundle. */
export const Runtime = {
  /** Node: an extension host, on the desktop or on the server of a remote window, or a process it starts. */
  NODE: "node",
  /** A web worker of the web extension host, which on vscode.dev is of whatever browser that is open in. */
  WEB: "web",
  /** A webview. */
  PAGE: "page"
} as const;

/** One of {@link Runtime}. */
export type Runtime = (typeof Runtime)[keyof typeof Runtime];

/** APIs that belong together, which a bundle uses and the oldest engine of its runtime lacks. */
export interface Lacked {
  names: readonly string[];
  /** The first Chrome that has them, or `undefined` while none has. */
  chrome: number | undefined;
  runtime: Runtime;
}

/** Those that no polyfill was added for. */
export type Missing = Lacked & ReturnType<typeof missingIn>[number];

/** What the bundles of one run of the build share. */
export interface Polyfills {
  /** The extension folder. */
  root: string;
  engines: OldestEngines;
  /** Whether the project wants any. */
  isEnabled: boolean;
  added: Lacked[];
  missing: Missing[];
}

/** Starts the record of one run of the build. */
export function createPolyfills({ root, config }: { root: string; config: Pick<DevConfig, "polyfills"> }) {
  const polyfills: Polyfills = {
    root,
    engines: oldestEnginesOf(root),
    isEnabled: config.polyfills,
    added: [],
    missing: []
  };
  return polyfills;
}

/** A bundle's part of the record. */
export interface BundlePolyfills {
  polyfills: Polyfills;
  runtime: Runtime;
  /** Whose globals it runs with. */
  realm: Realm;
}

/**
 * The part of a page's worker, which takes `Temporal` by import too: one that waits for a module misses what the page
 * posts to it until then.
 */
export function ofPageWorker(polyfills: Polyfills) {
  return {
    polyfills,
    runtime: Runtime.PAGE,
    realm: Realm.HOST
  } satisfies BundlePolyfills;
}

/**
 * What a bundle runs on, for the catalog: the oldest engine as a Chrome version. MDN dates the APIs apart for the
 * browsers of vscode.dev, so there everything counts as lacked; what the browser has stays as it is.
 */
export function targetOf({ polyfills: { engines }, runtime, realm }: BundlePolyfills) {
  const engine = {
    [Runtime.NODE]: engines.nodeV8,
    [Runtime.WEB]: ANY_ENGINE,
    [Runtime.PAGE]: engines.chromium
  }[runtime];
  return {
    engine,
    realm
  };
}

/** The globals that code for an engine takes by import, for the bundler to inject: `{ Temporal: [file, "Temporal"] }`. */
export function globalsFor(target: Parameters<typeof importedGlobalsFor>[0]) {
  return Object.fromEntries(
    importedGlobalsFor(target).map(({ name, module }) => [name, [module, name] satisfies [string, string]])
  );
}

/** Those of a bundle, unless the project wants none. */
export function injectedGlobals(bundle: BundlePolyfills) {
  return bundle.polyfills.isEnabled ? globalsFor(targetOf(bundle)) : {};
}

/** Tells whether code that is of no polyfill names an API, as the code of some of them names others. */
function namedOutside(chunks: readonly Rolldown.OutputChunk[]) {
  const modules = chunks
    .flatMap(chunk => Object.entries(chunk.modules))
    .filter(([id]) => !POLYFILL_PACKAGE.test(id))
    .map(([, { code }]) => code ?? "");
  return ({ signs }: Polyfill) => signs.every(sign => modules.some(code => sign.test(code)));
}

/** What the finished chunks of one realm use that their engine lacks: notes it, and returns what to install. */
export function takeStock({ chunks, ...bundle }: BundlePolyfills & { chunks: Rolldown.OutputChunk[] }) {
  const { polyfills, runtime, realm } = bundle;
  const { root, engines, isEnabled } = polyfills;
  // What a module of the project has imported by itself, or the bundler for it
  const modules = new Set(chunks.flatMap(({ moduleIds }) => moduleIds));
  function isBrought({ module }: { module: string }) {
    return modules.has(module.replaceAll("\\", "/"));
  }

  polyfills.missing.push(
    ...missingIn({
      root,
      chunks,
      realm,
      // The oldest of VS Code's own, as a warning can name no version of another browser
      engine: runtime === Runtime.NODE ? engines.nodeV8 : engines.chromium,
      isRefusing: !isEnabled,
      isBrought
    }).map(missing => ({
      ...missing,
      runtime
    }))
  );

  if (!isEnabled) {
    return [];
  }

  const target = targetOf(bundle);
  // The bundler was told to take these in where the code names them
  const taken = [...importedGlobalsFor(target), instantPolyfill(target)].filter(row => row !== undefined);
  const code = chunks.map(chunk => chunk.code);
  const isNamed = namedOutside(chunks);
  const due = polyfillsFor({
    code,
    ...target
  }).filter(polyfill => !isBrought(polyfill) && isNamed(polyfill));
  polyfills.added.push(
    ...[...taken.filter(isBrought), ...due].map(({ names, chrome }) => ({
      names: namesIn({
        names,
        code: code.join("\n")
      }),
      chrome,
      runtime
    }))
  );
  return due;
}

/** Those of the polyfills that a chunk may use by itself. */
export function usedBy({ chunk: { code }, due }: { chunk: Rolldown.OutputChunk; due: readonly Polyfill[] }) {
  return due.filter(({ signs }) => signs.some(sign => sign.test(code)));
}
