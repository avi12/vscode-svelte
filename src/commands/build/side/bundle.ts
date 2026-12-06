// Bundles each entrypoint beside the host modules and pages into one file of its own, for `build` and, with what swaps
// it into an open notebook or preview, for `dev`
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { InlineConfig, PluginOption } from "vite";
import * as z from "zod";

import { externalsPlugin } from "#commands/build/externals/plugin.ts";
import type { Shipment } from "#commands/build/externals/shipment.ts";
import { ModuleFormat } from "#commands/build/format.ts";
import { nodeBuiltinsPlugin } from "#commands/build/node-builtins.ts";
import { rootAliases } from "#runtime/host/root-alias.cjs";
import { hostConfigFile, pagesConfigFile } from "#shared/config.ts";
import type { ConfiguredExtension } from "#shared/config.ts";
import { PREVIEW_REGISTRY } from "#shared/hot/preview-client.ts";
import { readManifest } from "#shared/manifest/manifest.ts";
import { SideKind } from "#shared/side-entries.ts";
import type { SideEntry } from "#shared/side-entries.ts";
import { PLUGIN_MARKER, PluginFile, pluginManifest } from "#shared/typescript-plugin.ts";
import { importHostVite, importOwnVite } from "#shared/vite/own-vite.ts";

import { packageFolderPlugin } from "./package-folder.ts";
import {
  hashOf,
  noStylesheetPlugin,
  noTypeScriptPlugin,
  noVscodePlugin,
  recordPlugin,
  virtualPlugin
} from "./plugins.ts";
import type { BuildRecord } from "./plugins.ts";

const PREVIEW_CLIENT = fileURLToPath(new URL("../../../shared/hot/preview-client.ts", import.meta.url));
const RENDERER_SHELL = fileURLToPath(new URL("../../../shared/hot/renderer-shell.ts", import.meta.url));
const PLUGIN_MODULE = fileURLToPath(new URL("../../../shared/hot/typescript-plugin-module.ts", import.meta.url));
const PLUGIN_SHELL = fileURLToPath(new URL("../../../shared/hot/typescript-plugin-shell.ts", import.meta.url));
const PLUGIN_ENTRY_ID = "virtual:vscode-svelte/typescript-plugin";
const SHELL_ENTRY_ID = "virtual:vscode-svelte/typescript-plugin-shell";
const RENDERER_ENTRY_ID = "virtual:vscode-svelte/renderer";
const RETIRE_ENTRY_ID = "virtual:vscode-svelte/retire";
const PREVIEW_ENTRY_ID = "virtual:vscode-svelte/preview";
/** Replaced by the hash of the script it is in. */
const VERSION_PLACEHOLDER = "__vscodeSveltePreviewVersion__";

/** What one run of {@link bundleSideEntries} works on. */
interface SideBuild extends ConfiguredExtension {
  entries: readonly SideEntry[];
  /** For `dev`: unminified, and swapped into what is open. */
  isDev: boolean;
  /** Whether workers and servers run in a web worker: `dev --web`, or an extension with only a `browser` entry. */
  isWeb?: boolean;
  /** For `build`: where the dependencies that need their own files go; `dev` requires them where they are. */
  shipment?: Shipment;
}

/** One entry's build. */
interface EntryBuild extends SideBuild {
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

function specifierOf(file: string) {
  return JSON.stringify(file.replaceAll("\\", "/"));
}

async function buildFile({ root, config, isDev, entry, record, input, fileName, format, plugins, isModuleDefault }: FileBuild) {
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
      minify: !isDev,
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
function writeSignal({ build, fileName, content }: { build: EntryBuild; fileName: string; content: string }) {
  const file = `${path.posix.dirname(build.entry.output)}/${fileName}`;
  writeFileSync(path.join(build.root, file), content);
  build.signals.push(file);
}

const renderersSchema = z.looseObject({
  contributes: z
    .looseObject({
      notebookRenderer: z.array(z.looseObject({ entrypoint: z.unknown() })).optional()
    })
    .optional()
});

const extendingSchema = z.looseObject({
  extends: z.string(),
  path: z.string()
});

/** Whether the manifest says the renderer extends another, which hooks into it once and cannot be run again. */
function isExtendingRenderer({ root, entry }: EntryBuild) {
  const { contributes } = readManifest({
    folder: root,
    schema: renderersSchema
  });
  return (contributes?.notebookRenderer ?? []).some(({ entrypoint }) => {
    const found = extendingSchema.safeParse(entrypoint);
    return found.success && path.posix.normalize(found.data.path) === entry.output;
  });
}

async function buildRenderer(build: EntryBuild) {
  const { entry, root, isDev } = build;
  const isExtending = isDev && isExtendingRenderer(build);
  const isSwapped = isDev && !isExtending;
  if (isExtending) {
    console.warn(
      `Pending until you close and reopen the notebook: ${entry.output} extends another renderer, which VS Code ` +
        "hooks up once"
    );
  }

  const bundle = isSwapped ? `${entry.name}.impl.js` : path.posix.basename(entry.output);
  await buildFile({
    ...build,
    input: entry.file,
    fileName: bundle,
    format: ModuleFormat.ES,
    plugins: [
      noStylesheetPlugin(entry.file),
      packageFolderPlugin({
        root,
        folder: path.posix.dirname(entry.output),
        format: ModuleFormat.ES,
        record: build.record
      })
    ]
  });

  if (!isSwapped) {
    return;
  }

  const versionFile = `${entry.name}.version.json`;
  const parts = JSON.stringify({
    bundle,
    versionFile
  });
  const shell = [
    `import { hotRenderer } from ${specifierOf(RENDERER_SHELL)};`,
    `export const activate = hotRenderer(${parts});`,
    ""
  ].join("\n");
  await buildFile({
    ...build,
    input: RENDERER_ENTRY_ID,
    fileName: path.posix.basename(entry.output),
    format: ModuleFormat.ES,
    plugins: [virtualPlugin(new Map([[RENDERER_ENTRY_ID, shell]]))]
  });
  const written = readFileSync(path.join(root, path.posix.dirname(entry.output), bundle), "utf8");
  writeSignal({
    build,
    fileName: versionFile,
    content: JSON.stringify({ version: hashOf(written) })
  });
}

/** The script wrapped so a newer run first ends the older, then takes its place. */
function previewModules({ name, file }: SideEntry) {
  const client = specifierOf(PREVIEW_CLIENT);
  const named = JSON.stringify(name);
  return new Map([
    [RETIRE_ENTRY_ID, `import { retire } from ${client};\nretire(${named});\n`],
    [
      PREVIEW_ENTRY_ID,
      [
        `import "${RETIRE_ENTRY_ID}";`,
        `import * as script from ${specifierOf(file)};`,
        `import { follow } from ${client};`,
        `follow({ name: ${named}, version: "${VERSION_PLACEHOLDER}", dispose: Reflect.get(script, "dispose") });`,
        ""
      ].join("\n")
    ]
  ]);
}

const stylesSchema = z.looseObject({
  contributes: z.looseObject({ "markdown.previewStyles": z.array(z.string()).optional() }).optional()
});

function warnUnlinkedStyles({ root, styles }: { root: string; styles: string }) {
  const { contributes } = readManifest({
    folder: root,
    schema: stylesSchema
  });
  const linked = contributes?.["markdown.previewStyles"] ?? [];
  if (!linked.some(file => path.posix.normalize(file) === styles)) {
    console.warn(`contributes["markdown.previewStyles"] does not name ./${styles}, so the preview shows no styles`);
  }
}

async function buildPreview(build: EntryBuild) {
  const { entry, root, isDev } = build;
  let version = "";
  await buildFile({
    ...build,
    input: isDev ? PREVIEW_ENTRY_ID : entry.file,
    fileName: path.posix.basename(entry.output),
    format: ModuleFormat.IIFE,
    plugins: [
      packageFolderPlugin({
        root,
        folder: path.posix.dirname(entry.output),
        format: ModuleFormat.IIFE,
        record: build.record
      }),
      ...(isDev
        ? [
          virtualPlugin(previewModules(entry)),
          {
            name: "vscode-svelte:preview-version",
            renderChunk(code: string) {
              version = hashOf(code);
              return code.replace(VERSION_PLACEHOLDER, version);
            }
          }
        ]
        : [])
    ]
  });
  const styles = entry.output.replace(/js$/u, "css");
  const hasStyles = build.record.outputs.has(styles) && existsSync(path.join(root, styles));
  if (hasStyles) {
    warnUnlinkedStyles({
      root,
      styles
    });
  }

  if (!isDev) {
    return;
  }

  const versions = JSON.stringify({
    script: version,
    style: hasStyles ? hashOf(readFileSync(path.join(root, styles), "utf8")) : ""
  });
  const registry = `globalThis[${JSON.stringify(PREVIEW_REGISTRY)}]`;
  writeSignal({
    build,
    fileName: `${entry.name}.version.js`,
    content: `${registry}?.announce(${JSON.stringify(entry.name)}, ${versions});\n`
  });
}

const entriesSchema = z.looseObject({
  main: z.unknown().optional(),
  browser: z.unknown().optional()
});

/** What a web worker asks the file by: VS Code serves a script as one only under this ending. */
const SCRIPT_SUFFIX = ".js";

/** One script a web worker runs, which holds all it needs, also written under {@link SCRIPT_SUFFIX}. */
async function buildWorkerScript(build: EntryBuild) {
  const { root, entry, record } = build;
  await buildFile({
    ...build,
    input: entry.file,
    fileName: path.posix.basename(entry.output),
    format: ModuleFormat.IIFE,
    plugins: [nodeBuiltinsPlugin(root)]
  });
  const copy = `${entry.output}${SCRIPT_SUFFIX}`;
  copyFileSync(path.join(root, entry.output), path.join(root, copy));
  record.outputs.add(copy);
}

function buildNode(build: EntryBuild) {
  const { root, config, entry, shipment, isWeb } = build;
  const { main, browser } = readManifest({
    folder: root,
    schema: entriesSchema
  });
  const isBrowserOnly = main === undefined && browser !== undefined;
  if (isWeb || isBrowserOnly) {
    return buildWorkerScript(build);
  }

  // Server and worker folders share their parent's `node_modules`
  const shipsTo = path.dirname(path.join(root, path.posix.dirname(entry.output)));
  const externals = externalsPlugin({
    listed: config.shippedDependencies,
    ...(shipment === undefined ? {} : { collect: shipment.collectorFor(shipsTo) })
  });
  return buildFile({
    ...build,
    input: build.entry.file,
    fileName: path.posix.basename(build.entry.output),
    format: ModuleFormat.CJS,
    plugins: [externals]
  });
}

/** The plugin's folder, made only where a build made it: a dependency of that name is left alone. */
function claimPluginFolder({ root, entry }: EntryBuild) {
  const folder = path.join(root, path.posix.dirname(entry.output));
  const manifest = path.join(folder, PluginFile.MANIFEST);
  const isForeign =
    existsSync(folder) &&
    (lstatSync(folder).isSymbolicLink() ||
      !existsSync(manifest) ||
      Object(JSON.parse(readFileSync(manifest, "utf8")))[PLUGIN_MARKER] !== true);
  if (isForeign) {
    throw new Error(`${folder} is a package no build wrote: give ${entry.file} another name`);
  }

  mkdirSync(folder, { recursive: true });
  writeFileSync(manifest, pluginManifest(entry.name));
  return folder;
}

async function buildTypeScriptPlugin(build: EntryBuild) {
  const { entry, isDev, record } = build;
  const folder = claimPluginFolder(build);
  record.outputs.add(`${path.posix.dirname(entry.output)}/${PluginFile.MANIFEST}`);
  const source = [
    `import plugin from ${specifierOf(entry.file)};`,
    `import { pluginFactory } from ${specifierOf(PLUGIN_MODULE)};`,
    "export default pluginFactory(plugin);",
    ""
  ].join("\n");
  await buildFile({
    ...build,
    input: PLUGIN_ENTRY_ID,
    fileName: isDev ? PluginFile.IMPLEMENTATION : PluginFile.ENTRY,
    format: ModuleFormat.CJS,
    isModuleDefault: true,
    plugins: [noTypeScriptPlugin(entry.file), virtualPlugin(new Map([[PLUGIN_ENTRY_ID, source]]))]
  });

  if (!isDev) {
    rmSync(path.join(folder, PluginFile.IMPLEMENTATION), { force: true });
    return;
  }

  const shell = [
    `import { hotPluginFactory } from ${specifierOf(PLUGIN_SHELL)};`,
    `export default hotPluginFactory(__dirname + "/${PluginFile.IMPLEMENTATION}");`,
    ""
  ].join("\n");
  await buildFile({
    ...build,
    input: SHELL_ENTRY_ID,
    fileName: PluginFile.ENTRY,
    format: ModuleFormat.CJS,
    isModuleDefault: true,
    plugins: [virtualPlugin(new Map([[SHELL_ENTRY_ID, shell]]))]
  });
}

const BUILDERS = {
  [SideKind.RENDERER]: buildRenderer,
  [SideKind.PREVIEW]: buildPreview,
  [SideKind.SERVER]: buildNode,
  [SideKind.WORKER]: buildNode,
  [SideKind.TYPESCRIPT_PLUGIN]: buildTypeScriptPlugin
} as const;

/** Bundles the entries in parallel; returns what they were made from and what was written. */
export async function bundleSideEntries(run: SideBuild) {
  const record: BuildRecord = {
    inputs: new Set(),
    outputs: new Set()
  };
  const signals: string[] = [];
  await Promise.all(
    run.entries.map(entry =>
      BUILDERS[entry.kind]({
        ...run,
        entry,
        record,
        signals
      })
    )
  );
  return {
    inputs: [...record.inputs],
    outputs: [...record.outputs],
    signals
  };
}
