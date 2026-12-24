// What a build adds to its bundles so that code runs on the oldest engine that `engines.vscode` allows, and what it
// could not add. The catalog of `src/es` knows what an engine lacks; this knows which engine runs which bundle
import type { Rolldown } from "vite";

import { ANY_ENGINE, importedGlobalsFor, namesIn, polyfillsFor, Realm } from "#es/catalog.ts";
import type { Polyfill } from "#es/catalog.ts";
import { isPolyfillCode } from "#es/polyfills.ts";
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
    realm,
    isNode: runtime === Runtime.NODE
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

/** Tells whether the chunks have the module of a polyfill: one of the project's imports it, or the bundler for it. */
function broughtIn(chunks: readonly Rolldown.OutputChunk[]) {
  const modules = new Set(chunks.flatMap(({ moduleIds }) => moduleIds));
  return ({ module }: { module: string }) => modules.has(module.replaceAll("\\", "/"));
}

/** What a finished bundle is looked through for. */
interface Stock extends BundlePolyfills {
  chunks: readonly Rolldown.OutputChunk[];
  /** The chunks by the realm they run in, where that is not one for all of them. A chunk may be in several. */
  realms?: readonly (readonly Rolldown.OutputChunk[])[];
}

/** What the finished chunks use that their engine lacks: notes it, and returns what to install. */
export function takeStock({ chunks, realms = [chunks], ...bundle }: Stock) {
  const { polyfills, runtime } = bundle;
  const { root, engines, isEnabled } = polyfills;
  const target = targetOf(bundle);
  const missing = realms.flatMap(realm =>
    missingIn({
      root,
      chunks: realm,
      ...target,
      // The oldest of VS Code's own, as a warning can name no version of another browser
      engine: runtime === Runtime.NODE ? engines.nodeV8 : engines.chromium,
      isRefusing: !isEnabled,
      isBrought: broughtIn(realm)
    })
  );
  polyfills.missing.push(
    ...missing.map(api => ({
      ...api,
      runtime
    }))
  );

  if (!isEnabled) {
    return [];
  }

  // The bundler was told to take these in where the code names them, so they are there before it runs
  const instant = instantPolyfill(target);
  const taken = [...importedGlobalsFor(target), instant].filter(row => row !== undefined).filter(broughtIn(chunks));
  const code = chunks.map(chunk => chunk.code);
  // The code of some polyfills names others
  const modules = chunks
    .flatMap(chunk => Object.entries(chunk.modules))
    .filter(([id]) => !isPolyfillCode(id))
    .map(([, module]) => module.code ?? "");
  // One that the project imports by itself is among them: that import may be of another page, or run too late
  const due = polyfillsFor({
    code,
    modules,
    ...target
  }).filter(
    polyfill => !taken.includes(polyfill) && polyfill.signs.every(sign => modules.some(part => sign.test(part)))
  );
  polyfills.added.push(
    ...[...taken, ...due].map(({ names, chrome }) => ({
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
