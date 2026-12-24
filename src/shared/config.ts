import { existsSync } from "node:fs";
import path from "node:path";

import * as z from "zod";

import { DEFAULT_MAX_OPERATION_MINUTES } from "#shared/native/operations/types.ts";

/** The pages' Vite config file looked for when none is configured. */
const DEFAULT_PAGES_CONFIG_FILE = "vite.config.ts";
/** Vite's own default port. */
const DEFAULT_PORT = 5173;
const MAX_PORT = 65_535;

/** The shape of what `vscode-svelte.config.ts` exports by default; the file and every key are optional. */
export const devConfigSchema = z
  .strictObject({
    /** The Vite config files, relative to the extension folder. */
    vite: z
      .strictObject({
        /** The one of the host modules; omit for Vite's defaults. */
        host: z.string().optional(),
        /** The one of the webviews; `vite.config.ts` when there is one. */
        pages: z.string().optional()
      })
      .readonly()
      .prefault({}),
    /** Whether `@/` imports resolve from the extension folder; `false` for an extension that maps `@/` itself. */
    rootAlias: z.boolean().default(true),
    /**
     * Dependencies of the Node bundles to ship as files in a `node_modules` beside them, on top of those a build finds
     * to need it: native addons, `.wasm` and packages of prebuilt binaries.
     */
    shippedDependencies: z.array(z.string().min(1)).readonly().default([]),
    /**
     * Whether the built extension documents the CSS keywords (MDN pages and sentences, the global words, the named colours
     * with a swatch) by itself, even without a `defineSymbolDocs`; an entrypoint that documents CSS symbols brings them
     * too, and nothing is shown twice.
     */
    cssKeywords: z.boolean().default(true),
    /**
     * Whether the built extension documents the HTML attributes and their values (sentences and links) by itself, with or
     * without a `defineSymbolDocs`; an entrypoint that documents HTML symbols brings them too, and nothing is shown twice.
     */
    htmlAttributes: z.boolean().default(true),
    /**
     * Whether a build adds the JavaScript that its code uses and the oldest VS Code of `engines.vscode` lacks, such as
     * `Temporal` or `Iterator.zip`. With `false` it adds none, and warns of each use instead.
     */
    polyfills: z.boolean().default(true),
    /** The development server. */
    dev: z
      .strictObject({
        server: z
          .strictObject({
            /** The port the webviews are served from; give each extension you develop at once its own. */
            port: z.int().min(1).max(MAX_PORT).default(DEFAULT_PORT)
          })
          .readonly()
          .prefault({})
      })
      .readonly()
      .prefault({}),
    /**
     * Has `dev` leave activation to the extension's events, as the published one does, rather than activate it in every
     * window. A changed event applies at the next window reload.
     */
    lazyActivation: z.boolean().default(false),
    /**
     * How long, in minutes, work a hot swap left running (a download with its progress, a detached operation) may go
     * on before it is cut off. A swap never interrupts it before then.
     */
    maxOperationMinutes: z.number().positive().default(DEFAULT_MAX_OPERATION_MINUTES),
    /**
     * Opens the webviews' server to other machines, which it is closed to by default (loopback only). Every request then
     * needs a token: yours, or a random one the server prints once.
     */
    remote: z
      .strictObject({
        /** The address to listen on; every interface by default. */
        bind: z.string().min(1).optional(),
        /** Letters, digits and `-._~`; random when omitted. */
        token: z.string().min(1).optional()
      })
      .readonly()
      .optional()
  })
  .readonly();

/** A `vscode-svelte.config.ts` configuration, with the defaults filled in. */
export type DevConfig = z.infer<typeof devConfigSchema>;

/** The configuration file's name, in the extension folder. */
export const CONFIG_FILE = "vscode-svelte.config.ts";

/** Where the webviews of a configuration are served in development. */
export function pagesOrigin({ dev }: DevConfig) {
  return `http://localhost:${dev.server.port}`;
}

/** An extension folder with its configuration. */
export interface ConfiguredExtension {
  /** The extension folder. */
  root: string;
  config: DevConfig;
}

/**
 * The Vite config file of the host modules, absolute, or `false` for none, which keeps Vite from picking up the
 * webviews' config in the extension folder `root`.
 */
export function hostConfigFile({ root, config }: ConfiguredExtension) {
  return config.vite.host === undefined ? false : path.resolve(root, config.vite.host);
}

/** The Vite config file of the webviews, absolute, or `false` when there is none. */
export function pagesConfigFile({ root, config }: ConfiguredExtension) {
  if (config.vite.pages !== undefined) {
    return path.resolve(root, config.vite.pages);
  }

  const file = path.resolve(root, DEFAULT_PAGES_CONFIG_FILE);
  return existsSync(file) ? file : false;
}

/** Types a configuration in `vscode-svelte.config.ts`. */
export function defineConfig(config: z.input<typeof devConfigSchema>) {
  return config;
}
