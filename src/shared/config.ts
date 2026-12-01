import { existsSync } from "node:fs";
import path from "node:path";

import * as zod from "zod";

/** The pages' Vite config file looked for when none is configured. */
const DEFAULT_PAGES_CONFIG_FILE = "vite.config.ts";
/** Vite's own default port. */
const DEFAULT_PORT = 5173;
const MAX_PORT = 65_535;

/** The shape of the `config` that `vscode-svelte.config.ts` exports; the file and every key are optional. */
export const devConfigSchema = zod
  .strictObject({
    /** The Vite config file of the host modules, relative to the extension folder; omit for Vite's defaults. */
    hostConfigFile: zod.string().optional(),
    /** The Vite config file of the webviews; `vite.config.ts` when there is one. */
    pagesConfigFile: zod.string().optional(),
    /** Whether `@/` imports resolve from the extension folder; `false` for an extension that maps `@/` itself. */
    rootAlias: zod.boolean().default(true),
    /** The port the webviews are served from; give each extension you develop at once its own. */
    port: zod.int().min(1).max(MAX_PORT).default(DEFAULT_PORT)
  })
  .readonly();

/** A `vscode-svelte.config.ts` configuration, with the defaults filled in. */
export type DevConfig = zod.infer<typeof devConfigSchema>;

/** The configuration file's name, in the extension folder. */
export const CONFIG_FILE = "vscode-svelte.config.ts";

/** Where the webviews of a configuration are served in development. */
export function pagesOrigin({ port }: DevConfig) {
  return `http://localhost:${port}`;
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
  return config.hostConfigFile === undefined ? false : path.resolve(root, config.hostConfigFile);
}

/** The Vite config file of the webviews, absolute, or `false` when there is none. */
export function pagesConfigFile({ root, config }: ConfiguredExtension) {
  if (config.pagesConfigFile !== undefined) {
    return path.resolve(root, config.pagesConfigFile);
  }

  const file = path.resolve(root, DEFAULT_PAGES_CONFIG_FILE);
  return existsSync(file) ? file : false;
}

/** Types a configuration in `vscode-svelte.config.ts`. */
export function defineConfig(config: zod.input<typeof devConfigSchema>) {
  return config;
}
