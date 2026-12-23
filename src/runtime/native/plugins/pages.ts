// What the plugins' compiler makes for the pages alone: stylesheets, which Vite's CSS plugin compiles as it does in a
// build, and a virtual stylesheet made of every source

import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import type { DevEnvironment } from "vite";

import { sheetOfServer, textModule } from "./page-parts/served-files.ts";

/** The stylesheets Vite's preprocessors and PostCSS compile. */
export const STYLESHEET = /\.(?:css|less|sass|scss|styl|stylus|pcss|postcss|sss)$/u;
/** The sources whose contents a plugin may make a virtual stylesheet of, and the folders that hold none. */
const SCANNED = /\.(?:svelte|html|m?[jt]sx?|mdx)$/u;
const UNSCANNED = new Set(["node_modules", "out", "dist"]);

/** The sources under a folder, installed and built ones left out. */
async function sourcesUnder(folder: string) {
  const sources: string[] = [];
  // One folder at a time: a tree of thousands of folders never has more than the one being read open
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const file = path.join(folder, entry.name);
    if (entry.isDirectory()) {
      const isSkipped = entry.name.startsWith(".") || UNSCANNED.has(entry.name);
      if (!isSkipped) {
        sources.push(...(await sourcesUnder(file)));
      }
    } else if (SCANNED.test(entry.name)) {
      sources.push(file.replaceAll("\\", "/"));
    }
  }

  return sources;
}

/** Whether a module's id is a stylesheet's, as it is rather than asked something of. */
export function isStylesheet(id: string) {
  return !id.includes("?") && STYLESHEET.test(id);
}

/** Builds the modules that webview pages load. */
export function createPageModules({
  viteRoot,
  container,
  sourceRoot,
  record
}: {
  viteRoot: string;
  /** Holds Vite's CSS plugin beside the config's. */
  container: DevEnvironment["pluginContainer"];
  /** The folder whose sources a virtual stylesheet is made of. */
  sourceRoot: string;
  /** Takes a file the module at hand is made from. */
  record: (file: string) => void;
}) {
  /**
   * Shows the plugins every source, and takes each as an input. A stylesheet that is no file, such as UnoCSS's, is
   * made of what its plugin has transformed, which in Vite is what the page runs.
   */
  async function scanSources() {
    for (const file of await sourcesUnder(sourceRoot)) {
      record(file);
      await container.transform(await readFile(file, "utf8"), file).catch(() => {
        // Its own module says why it does not compile
      });
    }
  }

  /**
   * A stylesheet's code, or with `?inline` the module of its text; `undefined` for any other module. `servedAs` is the
   * module as the server names it, which may be a stub's file.
   */
  async function stylesheet({ id, servedAs, text }: { id: string; servedAs: string; text: string }) {
    const [file = "", query = ""] = id.split("?");
    const isInline = new URLSearchParams(query).has("inline");
    const isStyled = STYLESHEET.test(file) && (query === "" || isInline);
    if (!isStyled) {
      return undefined;
    }

    const { code } = await container.transform(text, id);
    const sheet = {
      css: code,
      root: viteRoot
    };
    return isInline
      ? textModule(sheet)
      : sheetOfServer({
          ...sheet,
          servedAs
        });
  }

  return {
    stylesheet,
    scanSources
  };
}
