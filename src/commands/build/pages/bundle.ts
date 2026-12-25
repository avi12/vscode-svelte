// Builds the webview pages into the pages' output folder, on the extension's own Vite
import path from "node:path";

import { ModuleFormat } from "#commands/build/format.ts";
import type { Entrypoints } from "#commands/build/host-bundle.ts";
import { keepNamesByDefault } from "#commands/build/keep-names.ts";
import { pageStylesPlugin } from "#commands/build/page-styles.ts";
import { pagePolyfills, scriptPolyfills, workerGlobals } from "#commands/build/polyfills/plugin.ts";
import { ofPageWorker, Runtime } from "#commands/build/polyfills/polyfills.ts";
import type { Polyfills } from "#commands/build/polyfills/polyfills.ts";
import { Realm } from "#es/catalog.ts";
import { classFields } from "#runtime/native/plugins/class-fields.ts";
import { pagesConfigFile } from "#shared/config.ts";
import type { ConfiguredExtension } from "#shared/config.ts";
import { PAGE_ENTRY, PAGES_OUT_FOLDER } from "#shared/protocol.ts";
import { importAttributes } from "#shared/vite/import-attributes.ts";
import { ownEffects } from "#shared/vite/own-effects.ts";
import { HOST_VITE_FOLDER, importHostVite, importOwnVite } from "#shared/vite/own-vite.ts";
import { pagesViteOptions } from "#shared/vite/pages-vite.ts";
import { acceptLatestSyntax } from "#shared/vite/svelte-syntax.ts";

import { minifierErrors } from "./css-minifier.ts";
import { modifiedUrls } from "./css-urls.ts";
import { pageDefaults } from "./defaults.ts";
import { remoteStyles } from "./remote-styles.ts";
import { pagesRoot } from "./svelte-config.ts";
import { pageWorkers, standaloneWorker } from "./workers.ts";

/** The pages {@link buildPages} wrote. */
export interface BuiltPages {
  /** The output folder, absolute. */
  folder: string;
  /** Each page's folder name, which names its `<page>.js` and `<page>.css`. */
  pages: string[];
}

/** What {@link buildPages} works on. */
interface PagesBuild extends ConfiguredExtension {
  entrypoints: Entrypoints;
  polyfills: Polyfills;
}

/** Builds each page into its `<page>.js` and `<page>.css`. */
export async function buildPages({ root, config, entrypoints, polyfills }: PagesBuild) {
  const { folder: pagesFolder, pages } = entrypoints;
  const folder = path.join(root, PAGES_OUT_FOLDER);
  acceptLatestSyntax();
  const vite = await importOwnVite(root);
  const minifier = minifierErrors(root);
  // The extension's Vite may be older than the one that has the visitor of a syntax tree
  const hostVite = await importHostVite();
  const workerPolyfills = ofPageWorker(polyfills);
  const hostParts = {
    vite: hostVite,
    viteFolder: HOST_VITE_FOLDER
  };
  try {
    await vite.build({
      ...pagesViteOptions({
        root,
        config
      }),
      configFile: pagesConfigFile({
        root,
        config
      }),
      // The Svelte plugin looks for its config here; `pagesRoot` then makes it the pages' folder
      root,
      logLevel: "warn",
      // A webview loads the pages' files relative to the page's script, never from a site root
      base: "./",
      build: {
        outDir: folder,
        emptyOutDir: true,
        // One folder, so a page's gathered stylesheet keeps each relative `url()` of its parts
        assetsDir: "",
        rollupOptions: {
          input: Object.fromEntries(pages.map(page => [page, path.join(pagesFolder, page, PAGE_ENTRY)])),
          output: {
            format: ModuleFormat.ES,
            entryFileNames: "[name].js"
          }
        }
      },
      worker: {
        plugins: () => [
          importAttributes({ isPage: false }),
          ownEffects(root),
          pageWorkers({
            vite: hostVite,
            isNested: true
          }),
          standaloneWorker(hostVite),
          scriptPolyfills(workerPolyfills),
          classFields(hostParts)
        ]
      },
      plugins: [
        pagesRoot({
          root,
          pagesFolder
        }),
        pageDefaults(polyfills.engines),
        keepNamesByDefault(),
        importAttributes(),
        ownEffects(root),
        pageWorkers({ vite: hostVite }),
        modifiedUrls(),
        remoteStyles(),
        workerGlobals(workerPolyfills),
        pagePolyfills({
          polyfills,
          runtime: Runtime.PAGE,
          realm: Realm.PAGE
        }),
        minifier.plugin,
        pageStylesPlugin(pages),
        classFields(hostParts)
      ]
    });
  } catch (error) {
    throw minifier.explain(error);
  }

  return {
    folder,
    pages
  } satisfies BuiltPages;
}
