// One Vite build of one file of an entry, and what the build of each kind of entry works on
import { writeFileSync } from "node:fs";
import path from "node:path";

import type { InlineConfig, PluginOption } from "vite";

import type { Shipment } from "#commands/build/externals/shipment.ts";
import { ModuleFormat } from "#commands/build/format.ts";
import { minifyByDefault } from "#commands/build/minify.ts";
import { noVscodePlugin, recordPlugin } from "#commands/build/side/plugins.ts";
import type { BuildRecord } from "#commands/build/side/plugins.ts";
import { rootAliases } from "#runtime/host/root-alias.ts";
import { hostConfigFile, pagesConfigFile } from "#shared/config.ts";
import type { ConfiguredExtension } from "#shared/config.ts";
import type { SideEntry } from "#shared/side-entries.ts";
import { SideKind } from "#shared/side-entries.ts";
import { importAttributes } from "#shared/vite/import-attributes.ts";
import { importHostVite, importOwnVite } from "#shared/vite/own-vite.ts";

/** What one run of {@link bundleSideEntries} works on. */
export interface SideBuild extends ConfiguredExtension {
  entries: readonly SideEntry[];
  /** For `dev`: unminified, and swapped into what is open. */
  isDev: boolean;
  /** Whether workers and servers run in a web worker: `dev --web`, or an extension with only a `browser` entry. */
  isWeb?: boolean;
  /** For `build`: where the dependencies that need their own files go; `dev` requires them where they are. */
  shipment?: Shipment;
}

/** One entry's build. */
export interface EntryBuild extends SideBuild {
  entry: SideEntry;
  record: BuildRecord;
  /** The version files of `dev`, from the extension folder, written once what they name is there. */
  signals: string[];
}

/** One Vite build of one file. */
interface FileBuild extends EntryBuild {
  input: string;
  /** The file's name in the entry's folder. */
  fileName: string;
  format: ModuleFormat;
  plugins: PluginOption[];
  /** Whether the default export is the module itself. */
  isModuleDefault?: boolean;
}

/** The kinds whose script runs in a webview, which has stylesheets. */
const PAGE_KINDS: ReadonlySet<SideEntry["kind"]> = new Set([SideKind.RENDERER, SideKind.PREVIEW]);

/** The file as an `import` of a generated module names it. */
export function specifierOf(file: string) {
  return JSON.stringify(file.replaceAll("\\", "/"));
}

/** Runs Vite for one output file. */
export async function buildFile({
  root,
  config,
  isDev,
  entry,
  record,
  input,
  fileName,
  format,
  plugins,
  isModuleDefault
}: FileBuild) {
  const isNode = format === ModuleFormat.CJS;
  const folder = path.posix.dirname(entry.output);
  const pagesConfig = pagesConfigFile({
    root,
    config
  });
  // A webview's script compiles as the pages do, with their plugins; Node's as the host modules
  const isPageLike = !isNode && pagesConfig !== false;
  const vite = isPageLike ? await importOwnVite(root) : await importHostVite();
  const options = {
    root,
    configFile: isNode
      ? hostConfigFile({
          root,
          config
        })
      : pagesConfig,
    logLevel: "warn",
    publicDir: false,
    resolve: {
      alias: rootAliases({
        root,
        isEnabled: config.rootAlias
      }),
      tsconfigPaths: true,
      dedupe: ["svelte"]
    },
    ...(isNode
      ? {
          ssr: {
            noExternal: true
          }
        }
      : {
          define: {
            "process.env.NODE_ENV": JSON.stringify(isDev ? "development" : "production")
          }
        }),
    plugins: [
      noVscodePlugin(entry.file),
      importAttributes({ isPage: PAGE_KINDS.has(entry.kind) }),
      ...(isDev ? [] : [minifyByDefault()]),
      ...plugins,
      recordPlugin({
        record,
        folder
      })
    ],
    build: {
      ssr: isNode,
      outDir: path.join(root, folder),
      emptyOutDir: false,
      copyPublicDir: false,
      ...(isDev ? { minify: false } : {}),
      cssCodeSplit: false,
      // A webview's script has no base to resolve a file from, so each asset is part of it
      assetsInlineLimit: Number.MAX_SAFE_INTEGER,
      rollupOptions: {
        input,
        preserveEntrySignatures: format === ModuleFormat.IIFE ? false : "strict",
        output: {
          format,
          // tsserver calls the module itself, `module.exports = factory`
          ...(isModuleDefault ? { exports: "default" as const } : {}),
          entryFileNames: fileName,
          assetFileNames: `${entry.name}[extname]`,
          codeSplitting: false
        }
      }
    }
  } satisfies InlineConfig;
  await vite.build(options);
}

/** Written after the bundle it names, and listed apart, so it is installed after it too. */
export function writeSignal({ build, fileName, content }: { build: EntryBuild; fileName: string; content: string }) {
  const file = `${path.posix.dirname(build.entry.output)}/${fileName}`;
  writeFileSync(path.join(build.root, file), content);
  build.signals.push(file);
}
