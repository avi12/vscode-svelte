import { cpSync, existsSync, rmSync, statSync } from "node:fs";
import path from "node:path";

import * as z from "zod";

import { i18nProblems, syncManifestTranslations } from "#i18n/catalog.ts";
import { rootAliases } from "#runtime/host/root-alias.cjs";
import { hostConfigFile, pagesConfigFile } from "#shared/config.ts";
import type { ConfiguredExtension } from "#shared/config.ts";
import { checkManifest, Severity } from "#shared/manifest/contributions.ts";
import { entrypointsOf } from "#shared/entrypoints.ts";
import { sideEntrypointsOf, SideKind } from "#shared/side-entries.ts";
import type { SideEntry } from "#shared/side-entries.ts";
import { browserSchema, mainSchema, readManifest } from "#shared/manifest/manifest.ts";
import { importHostVite, importOwnVite } from "#shared/vite/own-vite.ts";
import type { Vite } from "#shared/vite/own-vite.ts";
import { pagesViteOptions } from "#shared/vite/pages-vite.ts";
import { PAGE_ENTRY, PAGES_OUT_FOLDER, PUBLIC_FOLDER } from "#shared/protocol.ts";

import { syncDeclarations } from "./declarations.ts";
import { externalsPlugin } from "./externals/plugin.ts";
import { createShipment } from "./externals/shipment.ts";
import type { Shipment, Shipped } from "./externals/shipment.ts";
import { ModuleFormat } from "./format.ts";
import { HOST_ENTRY_ID, hostEntryPlugin } from "./host-entry.ts";
import { nodeBuiltinsPlugin } from "./node-builtins.ts";
import { pageStylesPlugin } from "./page-styles.ts";
import { bundleSideEntries } from "./side/bundle.ts";

/** The module the extension host provides, which stays a `require`. */
const VSCODE_MODULE = "vscode";

const hostManifestSchema = z
  .object({
    main: mainSchema.optional(),
    browser: browserSchema.optional()
  })
  .check(
    z.refine(({ main, browser }) => main !== undefined || browser !== undefined, {
      message: "package.json needs `main`, `browser` or both: the entries VS Code runs in Node and in the browser"
    })
  );

/** One host bundle {@link buildExtension} wrote. */
interface BuiltBundle {
  /** The extension host it runs in. */
  target: (typeof HostTarget)[keyof typeof HostTarget];
  /** The bundle, the manifest's `main` or `browser`, absolute. */
  file: string;
  /** Its size in bytes. */
  bytes: number;
}

/** The host bundles {@link buildExtension} wrote: one for each of `main` and `browser` the manifest names. */
interface BuiltHost {
  bundles: BuiltBundle[];
}

/** The pages {@link buildExtension} wrote. */
interface BuiltPages {
  /** The output folder, absolute. */
  folder: string;
  /** Each page's folder name, which names its `<page>.js` and `<page>.css`. */
  pages: string[];
}

/** What {@link buildExtension} wrote. */
interface BuildResult {
  host: BuiltHost;
  /** What the manifest holds that is wrong but does not fail the build. */
  warnings: string[];
  /** With webviews only. */
  pages?: BuiltPages;
  /** The bundles of the entrypoints beside the host modules and pages. */
  side: BuiltSide[];
  /** The dependencies copied beside the Node bundles, for those that need their own files. */
  shipped: Shipped[];
}

/** One such entry's bundle. */
interface BuiltSide {
  kind: SideEntry["kind"];
  /** Absolute. */
  file: string;
  bytes: number;
}

/**
 * Builds the extension in `root` for packaging: the host entrypoints into one minified CommonJS bundle at the
 * manifest's `main`, on the Vite they run on in development, and each webview page into the pages' output folder, on
 * the extension's own Vite, and each `<name>.<kind>.ts` entry into a file of its own.
 */
export async function buildExtension({ root, config }: ConfiguredExtension) {
  const entrypoints = entrypointsOf(root);
  const sideEntries = sideEntrypointsOf(root);
  const hasCode = entrypoints.hosts.length > 0 || entrypoints.pages.length > 0;
  const isEmpty = !hasCode && sideEntries.length === 0;
  if (isEmpty) {
    throw new Error(`No entrypoints in ${entrypoints.folder}`);
  }

  const { skipped } = await syncDeclarations({
    root,
    config
  });
  syncManifestTranslations(root);
  const problems = i18nProblems(root);
  if (problems.length > 0) {
    const lines = problems.map(({ locale, key, reason }) => `  ${locale}: ${key} (${reason})`);
    throw new Error(["The catalogs in _locales are inconsistent:", ...lines].join("\n"));
  }

  const warnings = manifestWarnings(root);
  if (skipped !== undefined) {
    warnings.push(skipped);
  }

  const shipment = createShipment({
    root,
    listed: config.shippedDependencies
  });
  // An extension of side entries alone, such as a renderer, has no `main` to write
  const host = hasCode
    ? await buildHost({
        vite: await importHostVite(),
        root,
        config,
        entrypoints,
        shipment
      })
    : { bundles: [] };
  const side = await buildSide({
    root,
    config,
    entries: sideEntries,
    shipment
  });
  const shipped = await shipment.write();
  warnings.push(...platformWarnings(shipped));

  if (entrypoints.pages.length === 0) {
    copyPublicFiles(root);
    return {
      host,
      side,
      shipped,
      warnings
    } satisfies BuildResult;
  }

  return {
    host,
    side,
    shipped,
    warnings,
    pages: await buildPages({
      vite: await importOwnVite(root),
      root,
      config,
      entrypoints
    })
  } satisfies BuildResult;
}

/** A package of prebuilt binaries is installed for this machine's platform alone. */
function platformWarnings(shipped: readonly Shipped[]) {
  const names = [...new Set(shipped.filter(({ isPlatformSpecific }) => isPlatformSpecific).flatMap(({ names }) => names))];
  const target = `${process.platform}-${process.arch}`;

  return names.length === 0
    ? []
    : [`${names.join(", ")}: native files, as installed for ${target}; package with \`vsce package --target ${target}\``];
}

/** What {@link buildSide} works on. */
interface SideBundles extends ConfiguredExtension {
  entries: readonly SideEntry[];
  shipment: Shipment;
}

/** Bundles the side entries into their folders, emptied first of what an earlier build or `dev` left. */
async function buildSide({ root, config, entries, shipment }: SideBundles) {
  // A plugin's folder is in `node_modules`, where its builder checks what it may replace
  const owned = entries.filter(({ kind }) => kind !== SideKind.TYPESCRIPT_PLUGIN);
  for (const folder of new Set(owned.map(({ output }) => path.dirname(output)))) {
    rmSync(path.join(root, folder), {
      recursive: true,
      force: true
    });
  }
  await bundleSideEntries({
    root,
    config,
    entries,
    isDev: false,
    shipment
  });
  return entries.map(({ kind, output }) => {
    const file = path.join(root, output);
    return {
      kind,
      file,
      bytes: statSync(file).size
    };
  }) satisfies BuiltSide[];
}

/**
 * What the manifest holds that is wrong; the build stops for a file it names that is missing or a setting that is
 * malformed, and goes on after the rest.
 */
function manifestWarnings(root: string) {
  const problems = checkManifest(root);
  const errors = problems.filter(({ severity }) => severity === Severity.ERROR);
  if (errors.length > 0) {
    throw new Error(errors.map(({ message }) => message).join("\n"));
  }

  return problems.map(({ message }) => message);
}

/** Without pages for Vite to copy them with, the public files still ship where a webview of the host loads them. */
function copyPublicFiles(root: string) {
  const source = path.join(root, PUBLIC_FOLDER);
  if (!existsSync(source)) {
    return;
  }

  const folder = path.join(root, PAGES_OUT_FOLDER);
  rmSync(folder, {
    recursive: true,
    force: true
  });
  cpSync(source, folder, { recursive: true });
}

/** What {@link buildHost} works on. */
interface HostBuild extends ConfiguredExtension {
  /** The Vite the host modules run on in development. */
  vite: Vite;
  entrypoints: Entrypoints;
  shipment: Shipment;
}

type Entrypoints = ReturnType<typeof entrypointsOf>;

/** Where a host bundle runs. */
export const HostTarget = {
  /** Node, the extension host of the desktop and of a remote. */
  NODE: "node",
  /** A web worker, the extension host of vscode.dev, github.dev and Codespaces in the browser. */
  WEB: "web"
} as const;

async function buildHost({ vite, root, config, entrypoints, shipment }: HostBuild) {
  const { main, browser } = readManifest({
    folder: root,
    schema: hostManifestSchema
  });
  const bundles: BuiltBundle[] = [];
  for (const [target, entry] of [
    [HostTarget.NODE, main],
    [HostTarget.WEB, browser]
  ] as const) {
    if (entry !== undefined) {
      const file = path.resolve(root, entry);
      await bundleHost({
        vite,
        root,
        config,
        entrypoints,
        shipment,
        target,
        file
      });
      bundles.push({
        target,
        file,
        bytes: statSync(file).size
      });
    }
  }
  return { bundles } satisfies BuiltHost;
}

/** What {@link bundleHost} writes, and for which extension host. */
interface HostBundle extends HostBuild {
  target: (typeof HostTarget)[keyof typeof HostTarget];
  /** The bundle, absolute. */
  file: string;
}

async function bundleHost({ vite, root, config, entrypoints, shipment, target, file }: HostBundle) {
  const isNode = target === HostTarget.NODE;
  await vite.build({
    root,
    configFile: hostConfigFile({
      root,
      config
    }),
    logLevel: "warn",
    // `@/` and the aliases from tsconfig `paths` resolve as in development, where the loader sets the same
    resolve: {
      alias: rootAliases({
        root,
        isEnabled: config.rootAlias
      }),
      tsconfigPaths: true
    },
    plugins: [
      hostEntryPlugin(entrypoints.hosts),
      // A web worker can load no file of a dependency, so its bundle keeps all of them inside
      ...(isNode
        ? [
            externalsPlugin({
              listed: shipment.listed,
              collect: shipment.collectorFor(path.dirname(file))
            })
          ]
        : [nodeBuiltinsPlugin(root)])
    ],
    // A worker has no `process`: a dependency's check of the environment is settled while building
    ...(isNode
      ? {}
      : {
          define: {
            "process.env.NODE_ENV": JSON.stringify("production")
          }
        }),
    // `vsce package --no-dependencies` ships no node_modules of the extension folder, so every dependency is bundled
    // but those the plugin above ships beside the bundle; Node's builtins stay external in a server build
    ssr: {
      noExternal: true
    },
    build: {
      // A web bundle is a client build, which resolves for the browser
      ...(isNode
        ? { ssr: true }
        : {
            target: "es2022",
            // As a library, `import()` stays itself: an application's gets Vite's preload helper, which reads
            // `import.meta` and `window`
            lib: {
              entry: HOST_ENTRY_ID,
              formats: [ModuleFormat.CJS]
            }
          }),
      outDir: path.dirname(file),
      // The folder of the entry may hold anything; the bundle overwrites only its own files
      emptyOutDir: false,
      copyPublicDir: false,
      minify: true,
      // Vite 8 also reads it, as the alias of `rolldownOptions`
      rollupOptions: {
        input: HOST_ENTRY_ID,
        // A client build drops the entry's exports unless told otherwise; the web extension host calls `activate`
        preserveEntrySignatures: "strict",
        external: [VSCODE_MODULE],
        output: {
          format: ModuleFormat.CJS,
          entryFileNames: path.basename(file),
          // One file: each entrypoint's dynamic import still evaluates it only when called
          codeSplitting: false
        }
      }
    }
  });
}

/** What {@link buildPages} works on. */
interface PagesBuild extends ConfiguredExtension {
  /** The extension's own Vite. */
  vite: Vite;
  entrypoints: Entrypoints;
}

async function buildPages({ vite, root, config, entrypoints: { folder: pagesRoot, pages } }: PagesBuild) {
  const folder = path.join(root, PAGES_OUT_FOLDER);
  await vite.build({
    ...pagesViteOptions({
      root,
      config
    }),
    configFile: pagesConfigFile({
      root,
      config
    }),
    root: pagesRoot,
    logLevel: "warn",
    // A webview loads the pages' files relative to the page's script, never from a site root
    base: "./",
    build: {
      outDir: folder,
      emptyOutDir: true,
      // One folder, so a page's gathered stylesheet keeps each relative `url()` of its parts
      assetsDir: "",
      rollupOptions: {
        input: Object.fromEntries(pages.map(page => [page, path.join(pagesRoot, page, PAGE_ENTRY)])),
        output: {
          format: ModuleFormat.ES,
          entryFileNames: "[name].js"
        }
      }
    },
    plugins: [pageStylesPlugin(pages)]
  });
  return {
    folder,
    pages
  } satisfies BuiltPages;
}
