import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import type * as viteApi from "vite";

import { MANIFEST_FILE } from "#shared/manifest/manifest.ts";

/** Vite's API. */
export type Vite = typeof viteApi;

/**
 * vscode-svelte's own folder. The host modules run and build on the Vite installed for it, whatever Vite the
 * extension pins, so an extension without webviews needs no Vite, and tsconfig `paths` resolve in every one.
 */
export const HOST_VITE_FOLDER = fileURLToPath(new URL("../../..", import.meta.url));

/** The Vite installed for the package in `folder`. */
async function importViteOf(folder: string) {
  const own = createRequire(path.join(folder, MANIFEST_FILE));
  const vite: Vite = await import(pathToFileURL(own.resolve("vite")).href);
  return vite;
}

/** The extension's own copy of Vite, so its pinned version and plugins serve and build its pages. */
export function importOwnVite(root: string) {
  return importViteOf(root);
}

/** The Vite the host modules build on: the one the installed loader runs them on in development. */
export function importHostVite() {
  return importViteOf(HOST_VITE_FOLDER);
}
