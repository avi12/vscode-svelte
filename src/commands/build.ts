import { cpSync, existsSync, rmSync, statSync } from "node:fs";
import path from "node:path";

import * as zod from "zod";

import { rootAliases } from "#runtime/host/root-alias.cjs";
import { hostConfigFile, pagesConfigFile } from "#shared/config.ts";
import type { ConfiguredExtension } from "#shared/config.ts";
import { entrypointsOf } from "#shared/entrypoints.ts";
import { mainSchema, readManifest } from "#shared/manifest.ts";
import { importHostVite, importOwnVite } from "#shared/own-vite.ts";
import type { Vite } from "#shared/own-vite.ts";
import { pagesViteOptions } from "#shared/pages-vite.ts";
import { PAGE_ENTRY, PAGES_OUT_FOLDER, PUBLIC_FOLDER } from "#shared/protocol.ts";

import { HOST_ENTRY_ID, hostEntryPlugin } from "./host-entry.ts";
import { pageStylesPlugin } from "./page-styles.ts";

/** The module the extension host provides, which stays a `require`. */
const VSCODE_MODULE = "vscode";

const hostManifestSchema = zod.object({ main: mainSchema });

/** The host bundle {@link buildExtension} wrote. */
interface BuiltHost {
  /** The bundle, the manifest's `main`, absolute. */
  file: string;
  /** Its size in bytes. */
  bytes: number;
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
  /** With webviews only. */
  pages?: BuiltPages;
}

/**
 * Builds the extension in `root` for packaging: the host entrypoints into one minified CommonJS bundle at the
 * manifest's `main`, on the Vite they run on in development, and each webview page into the pages' output folder, on
 * the extension's own Vite.
 */
export async function buildExtension({ root, config }: ConfiguredExtension) {
  const entrypoints = entrypointsOf(root);
  const isEmpty = entrypoints.hosts.length === 0 && entrypoints.pages.length === 0;
  if (isEmpty) {
    throw new Error(`No entrypoints in ${entrypoints.folder}`);
  }

  const host = await buildHost({
    vite: await importHostVite(),
    root,
    config,
    entrypoints
  });
  if (entrypoints.pages.length === 0) {
    copyPublicFiles(root);
    return { host } satisfies BuildResult;
  }

  return {
    host,
    pages: await buildPages({
      vite: await importOwnVite(root),
      root,
      config,
      entrypoints
    })
  } satisfies BuildResult;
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
}

type Entrypoints = ReturnType<typeof entrypointsOf>;

async function buildHost({ vite, root, config, entrypoints }: HostBuild) {
  const file = path.resolve(
    root,
    readManifest({
      folder: root,
      schema: hostManifestSchema
    }).main
  );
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
    plugins: [hostEntryPlugin(entrypoints.hosts)],
    // `vsce package --no-dependencies` ships no node_modules; Node's builtins stay external in a server build
    ssr: {
      noExternal: true
    },
    build: {
      ssr: true,
      outDir: path.dirname(file),
      // The folder of `main` may hold anything; the bundle overwrites only its own files
      emptyOutDir: false,
      copyPublicDir: false,
      minify: true,
      // Vite 8 also reads it, as the alias of `rolldownOptions`
      rollupOptions: {
        input: HOST_ENTRY_ID,
        external: [VSCODE_MODULE],
        output: {
          format: "cjs",
          entryFileNames: path.basename(file),
          // One file: each entrypoint's dynamic import still evaluates it only when called
          codeSplitting: false
        }
      }
    }
  });
  return {
    file,
    bytes: statSync(file).size
  } satisfies BuiltHost;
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
          format: "es",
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
