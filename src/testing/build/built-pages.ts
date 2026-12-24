// Builds the pages of a small extension, for the tests of the build
import { mkdirSync, readdirSync, readFileSync, realpathSync, symlinkSync } from "node:fs";
import path from "node:path";
import type { TestContext } from "node:test";
import { fileURLToPath } from "node:url";

import { buildPages } from "#commands/build/pages/bundle.ts";
import { createPolyfills } from "#commands/build/polyfills/polyfills.ts";
import { loadConfig } from "#commands/load-config.ts";
import { entrypointsOf } from "#shared/entrypoints.ts";

import { extensionFixture } from "./built-extension.ts";

const REPOSITORY = new URL("../../../", import.meta.url);
/** The packages an extension with pages has installed, and the folder that has each in this repository. */
const PACKAGES = [
  ["svelte", "node_modules/svelte"],
  ["vite", "node_modules/vite"],
  ["@sveltejs/vite-plugin-svelte", "examples/counter-view/node_modules/@sveltejs/vite-plugin-svelte"],
  ["vscode-svelte", "."]
] as const;

/** What {@link builtPages} builds. */
interface PagesFixture {
  context: TestContext;
  /** Each file's text by its path from the extension folder. */
  files: Readonly<Record<string, string>>;
}

/** Builds the extension's pages; what it returns reads them. */
export async function builtPages({ context, files }: PagesFixture) {
  const root = extensionFixture({
    context,
    files,
    // As the scaffold and the examples have it
    manifest: {
      sideEffects: false
    }
  });
  for (const [name, folder] of PACKAGES) {
    const link = path.join(root, "node_modules", name);
    mkdirSync(path.dirname(link), { recursive: true });
    symlinkSync(realpathSync.native(fileURLToPath(new URL(folder, REPOSITORY))), link, "junction");
  }

  const extension = {
    root,
    config: await loadConfig(root)
  };
  const polyfills = createPolyfills(extension);
  const { folder } = await buildPages({
    ...extension,
    entrypoints: entrypointsOf(root),
    polyfills
  });
  return {
    /** What the build found that no polyfill was added for. */
    missing: polyfills.missing,
    /** The output folder, absolute. */
    folder,
    /** The names of the files in it. */
    names: readdirSync(folder),
    read: (file: string) => readFileSync(path.join(folder, file), "utf8")
  };
}
