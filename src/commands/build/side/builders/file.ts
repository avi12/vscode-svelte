// One Vite build of one file of an entry, and what the build of each kind of entry works on
import { writeFileSync } from "node:fs";
import path from "node:path";

import type { InlineConfig, PluginOption } from "vite";

import type { Shipment } from "#commands/build/externals/shipment.ts";
import { ModuleFormat } from "#commands/build/format.ts";
import { keepNamesByDefault } from "#commands/build/keep-names.ts";
import { minifyByDefault } from "#commands/build/minify.ts";
import { pageDefaults } from "#commands/build/pages/defaults.ts";
import { scriptPolyfills } from "#commands/build/polyfills/plugin.ts";
import { createPolyfills, Runtime } from "#commands/build/polyfills/polyfills.ts";
import type { Polyfills } from "#commands/build/polyfills/polyfills.ts";
import { noPreloadPlugin, noVscodePlugin, recordPlugin } from "#commands/build/side/plugins.ts";
import type { BuildRecord } from "#commands/build/side/plugins.ts";
import { importMetaInNode, importMetaInScript } from "#commands/build/syntax/import-meta.ts";
import { regexpLiterals } from "#commands/build/syntax/regexp-literals.ts";
import { sloppyDependencies } from "#commands/build/syntax/sloppy-mode.ts";
import { targetByDefault } from "#commands/build/syntax/target.ts";
import { buildAwaiting, isAwaitRefusal } from "#commands/build/syntax/top-level-await.ts";
import { Realm } from "#es/catalog.ts";
import { rootAliases } from "#runtime/host/root-alias.ts";
import { classFields } from "#runtime/native/plugins/class-fields.ts";
import { hostConfigFile, pagesConfigFile } from "#shared/config.ts";
import type { ConfiguredExtension } from "#shared/config.ts";
import { oldestEnginesOf } from "#shared/engines/oldest-engines.ts";
import { targetsFor } from "#shared/engines/targets.ts";
import type { SideEntry } from "#shared/side-entries.ts";
import { SideKind } from "#shared/side-entries.ts";
import { importAttributes } from "#shared/vite/import-attributes.ts";
import { ownEffects } from "#shared/vite/own-effects.ts";
import { HOST_VITE_FOLDER, importHostVite, importOwnVite } from "#shared/vite/own-vite.ts";
import type { Vite } from "#shared/vite/own-vite.ts";
import { acceptLatestSyntax } from "#shared/vite/svelte-syntax.ts";

/** What one run of {@link bundleSideEntries} works on. */
export interface SideBuild extends ConfiguredExtension {
  entries: readonly SideEntry[];
  /** For `dev`: unminified, and swapped into what is open. */
  isDev: boolean;
  /** Whether workers and servers run in a web worker: `dev --web`, or an extension with only a `browser` entry. */
  isWeb?: boolean;
  /** For `build`: where the dependencies that need their own files go; `dev` requires them where they are. */
  shipment?: Shipment;
  /** For `build`: what it says of the polyfills afterwards; `dev` adds them without a word. */
  polyfills?: Polyfills;
}

/** One entry's build. */
export interface EntryBuild extends SideBuild {
  entry: SideEntry;
  record: BuildRecord;
  /** The version files of `dev`, from the extension folder, written once what they name is there. */
  signals: string[];
}

/** Where a script runs that a webview or a web worker loads, by the kind of its entry: how it knows its own URL. */
const SCRIPT_URL = {
  /** `document.currentScript` is there only while the script first runs. */
  PAGE: "document.baseURI",
  WORKER: "globalThis.location.href"
} as const;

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

/**
 * What the oldest engines of the extension need of the file: a renderer or a preview is built as a page is, the rest
 * for the extension host it belongs to.
 */
function enginePlugins({ vite, root, entry, format }: FileBuild & { vite: Vite }) {
  const engines = oldestEnginesOf(root);
  const targets = targetsFor(engines);
  const isPage = PAGE_KINDS.has(entry.kind);
  if (format === ModuleFormat.CJS) {
    return [
      targetByDefault(targets.node),
      regexpLiterals({
        vite,
        root
      }),
      importMetaInNode({
        vite,
        root,
        format
      })
    ];
  }

  return [
    ...(isPage
      ? [pageDefaults(engines)]
      : [
          targetByDefault(targets.web),
          regexpLiterals({
            vite,
            root,
            isWeb: true
          })
        ]),
    // An ES module has its own `import.meta`
    ...(format === ModuleFormat.IIFE
      ? [
          importMetaInScript({
            vite,
            root,
            url: isPage ? SCRIPT_URL.PAGE : SCRIPT_URL.WORKER
          })
        ]
      : [])
  ];
}

/** What runs the file. A webview's scripts share its globals with the scripts of other extensions. */
function runtimeOf({ entry, format }: FileBuild) {
  if (format === ModuleFormat.CJS) {
    return Runtime.NODE;
  }

  return PAGE_KINDS.has(entry.kind) ? Runtime.PAGE : Runtime.WEB;
}

/** Runs Vite for one output file. */
export async function buildFile(build: FileBuild) {
  const { root, config, isDev, entry, record, input, fileName, format, plugins, isModuleDefault } = build;
  const { polyfills = createPolyfills(build) } = build;
  const isNode = format === ModuleFormat.CJS;
  const folder = path.posix.dirname(entry.output);
  const pagesConfig = pagesConfigFile({
    root,
    config
  });
  // A webview's script compiles as the pages do, with their plugins; Node's as the host modules
  const isPageLike = !isNode && pagesConfig !== false;
  if (isPageLike) {
    acceptLatestSyntax();
  }

  const hostVite = await importHostVite();
  const vite = isPageLike ? await importOwnVite(root) : hostVite;
  function optionsFor(output: { format: ModuleFormat; input: string }) {
    return {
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
        noPreloadPlugin(),
        importAttributes({ isPage: PAGE_KINDS.has(entry.kind) }),
        ownEffects(root),
        sloppyDependencies({
          vite,
          canCompile: !PAGE_KINDS.has(entry.kind)
        }),
        ...enginePlugins({
          ...build,
          vite
        }),
        scriptPolyfills({
          polyfills,
          runtime: runtimeOf(build),
          realm: Realm.HOST
        }),
        ...(isDev ? [] : [minifyByDefault()]),
        keepNamesByDefault(),
        ...plugins,
        recordPlugin({
          record,
          folder
        }),
        classFields({
          vite: hostVite,
          viteFolder: HOST_VITE_FOLDER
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
          input: output.input,
          preserveEntrySignatures: format === ModuleFormat.IIFE ? false : "strict",
          output: {
            format: output.format,
            // As the sources are, which are ES modules
            strict: true,
            // tsserver calls the module itself, `module.exports = factory`
            ...(isModuleDefault ? { exports: "default" as const } : {}),
            entryFileNames: fileName,
            assetFileNames: `${entry.name}[extname]`,
            codeSplitting: false
          }
        }
      }
    } satisfies InlineConfig;
  }

  if (isModuleDefault) {
    try {
      await vite.build(
        optionsFor({
          format,
          input
        })
      );
    } catch (error) {
      throw isAwaitRefusal(error)
        ? new Error(
            `${entry.file}: tsserver takes a plugin as soon as it is loaded, so no module of it can \`await\` at its ` +
              "top level: start that work in `create` instead",
            { cause: error }
          )
        : error;
    }
    return;
  }

  await buildAwaiting({
    vite,
    root,
    format,
    input,
    optionsFor,
    // A process or a page runs the script and asks for nothing of it
    hasExports: false
  });
}

/** Written after the bundle it names, and listed apart, so it is installed after it too. */
export function writeSignal({ build, fileName, content }: { build: EntryBuild; fileName: string; content: string }) {
  const file = `${path.posix.dirname(build.entry.output)}/${fileName}`;
  writeFileSync(path.join(build.root, file), content);
  build.signals.push(file);
}
