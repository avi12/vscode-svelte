// The host bundles of `build`: one for each of `main` and `browser`
import { copyFileSync, statSync } from "node:fs";
import path from "node:path";

import * as z from "zod";

import { Realm } from "#es/catalog.ts";
import { HostTarget, runsOn } from "#runtime/entrypoints/discover.ts";
import type { Target } from "#runtime/entrypoints/discover.ts";
import { rootAliases } from "#runtime/host/root-alias.ts";
import { classFields } from "#runtime/native/plugins/class-fields.ts";
import { hostConfigFile } from "#shared/config.ts";
import type { ConfiguredExtension } from "#shared/config.ts";
import { targetsFor } from "#shared/engines/targets.ts";
import type { entrypointsOf } from "#shared/entrypoints.ts";
import { browserSchema, mainSchema, readManifest, webEntryFiles } from "#shared/manifest/manifest.ts";
import { importAttributes } from "#shared/vite/import-attributes.ts";
import { ownEffects } from "#shared/vite/own-effects.ts";
import { HOST_VITE_FOLDER } from "#shared/vite/own-vite.ts";
import type { Vite } from "#shared/vite/own-vite.ts";

import { externalsPlugin } from "./externals/plugin.ts";
import type { Shipment } from "./externals/shipment.ts";
import { ModuleFormat, nodeFormatOf } from "./format.ts";
import { HOST_ENTRY_ID, hostEntryPlugin } from "./host-entry.ts";
import { keepNamesByDefault } from "./keep-names.ts";
import { minifyByDefault } from "./minify.ts";
import { nodeBuiltinsPlugin } from "./node-builtins.ts";
import { scriptPolyfills } from "./polyfills/plugin.ts";
import { Runtime } from "./polyfills/polyfills.ts";
import type { Polyfills } from "./polyfills/polyfills.ts";
import { importMetaInNode, importMetaInScript } from "./syntax/import-meta.ts";
import { regexpLiterals } from "./syntax/regexp-literals.ts";
import { sloppyDependencies } from "./syntax/sloppy-mode.ts";
import { targetByDefault } from "./syntax/target.ts";
import { buildAwaiting } from "./syntax/top-level-await.ts";

/** The module the extension host provides, which stays external. */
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
  target: Target;
  /** The bundle, the manifest's `main` or `browser`, absolute. */
  file: string;
  /** Its size in bytes. */
  bytes: number;
}

/** The host bundles {@link buildExtension} wrote: one for each of `main` and `browser` the manifest names. */
export interface BuiltHost {
  bundles: BuiltBundle[];
}

/** What {@link buildHost} works on. */
interface HostBuild extends ConfiguredExtension {
  /** The Vite the host modules run on in development. */
  vite: Vite;
  entrypoints: Entrypoints;
  shipment: Shipment;
  polyfills: Polyfills;
}

/** The entrypoints on disk. */
export type Entrypoints = ReturnType<typeof entrypointsOf>;

export { HostTarget };

/** Bundles the host entrypoints for each extension host the manifest names an entry of. */
export async function buildHost(build: HostBuild) {
  const { root } = build;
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
      // Read before building, which refuses an entry the host cannot run
      const copies = target === HostTarget.WEB ? webEntryFiles(root).slice(1) : [];
      await bundleHost({
        ...build,
        target,
        file
      });
      for (const copy of copies) {
        copyFileSync(file, copy);
      }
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
  target: Target;
  /** The bundle, absolute. */
  file: string;
}

async function bundleHost({ vite, root, config, entrypoints, shipment, polyfills, target, file }: HostBundle) {
  const isNode = target === HostTarget.NODE;
  // The web extension host runs only CommonJS
  const format = isNode ? nodeFormatOf(file) : ModuleFormat.CJS;
  const targets = targetsFor(polyfills.engines);
  await buildAwaiting({
    vite,
    root,
    format,
    input: HOST_ENTRY_ID,
    // VS Code calls `activate` as soon as it has the bundle, whose entry imports each entrypoint by `import()`
    hasExports: true,
    optionsFor: output => ({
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
        minifyByDefault(),
        keepNamesByDefault(),
        targetByDefault(isNode ? targets.node : targets.web),
        importAttributes({ isPage: false }),
        ownEffects(root),
        sloppyDependencies({ vite }),
        scriptPolyfills({
          polyfills,
          runtime: isNode ? Runtime.NODE : Runtime.WEB,
          realm: Realm.HOST
        }),
        hostEntryPlugin({
          entrypoints: entrypoints.hosts.filter(entrypoint =>
            runsOn({
              entrypoint,
              host: target
            })
          ),
          implicitDocs: {
            cssKeywords: config.cssKeywords,
            htmlAttributes: config.htmlAttributes
          }
        }),
        // A web worker can load no file of a dependency, so its bundle keeps all of them inside
        ...(isNode
          ? [
              externalsPlugin({
                listed: shipment.listed,
                collect: shipment.collectorFor(path.dirname(file))
              }),
              regexpLiterals({
                vite,
                root
              }),
              importMetaInNode({
                vite,
                root,
                format
              })
            ]
          : [
              nodeBuiltinsPlugin(root),
              regexpLiterals({
                vite,
                root,
                isWeb: true
              }),
              importMetaInScript({
                vite,
                root,
                // VS Code gives the bundle no URL; `dev --web` gives a module one of this form
                url: JSON.stringify(`file:///${path.relative(root, file).replaceAll("\\", "/")}`)
              })
            ]),
        classFields({
          vite,
          viteFolder: HOST_VITE_FOLDER
        })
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
              // As a library, `import()` stays itself: an application's gets Vite's preload helper, which reads
              // `import.meta` and `window`
              lib: {
                entry: output.input,
                formats: [output.format]
              }
            }),
        outDir: path.dirname(file),
        // The folder of the entry may hold anything; the bundle overwrites only its own files
        emptyOutDir: false,
        copyPublicDir: false,
        // Vite 8 also reads it, as the alias of `rolldownOptions`
        rollupOptions: {
          input: output.input,
          // A client build drops the entry's exports unless told otherwise; the web extension host calls `activate`
          preserveEntrySignatures: "strict",
          external: [VSCODE_MODULE],
          output: {
            format: output.format,
            // As the sources are, which are ES modules
            strict: true,
            entryFileNames: path.basename(file),
            // One file: each entrypoint's dynamic import still evaluates it only when called
            codeSplitting: false
          }
        }
      }
    })
  });
}
