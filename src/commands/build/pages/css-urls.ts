import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import type { Plugin, Rollup } from "vite";

import { fileOfModule, STYLESHEET } from "./stylesheet.ts";

const HAS_MODIFIED_URL = /url\(\s*(?:"[^"\n]+"|'[^'\n]+')\s*[\w-]/iu;
/** An address that has more than itself within `url()`: `url("./x.svg" cross-origin(anonymous))`. */
const MODIFIED_URL = /(?<=(?<![\w-])url\(\s*(?<quote>["']))(?<address>[^"'\\\n]+)(?=\k<quote>\s*[\w-])/giu;
/** An address that is no file: a full URL, or an element of the page. */
const NO_FILE = /^(?:[a-z][a-z\d+.-]*:|\/\/|#)/iu;
const IMPORTED = /@import\s+(?:url\(\s*)?["']?(?<sheet>[^"')\s;]+)/gu;

/** The files a stylesheet is made of: its own, and those its `@import` rules name, which Vite puts into it. */
function sheetsOf(file: string) {
  const seen = new Set([file]);
  for (const sheet of seen) {
    for (const { groups } of readFileSync(sheet, "utf8").matchAll(IMPORTED)) {
      const imported = path.resolve(path.dirname(sheet), groups?.["sheet"] ?? "");
      if (existsSync(imported)) {
        seen.add(imported);
      }
    }
  }

  return [...seen];
}

/** What {@link fileOf} looks up. */
interface Referred {
  context: Rollup.PluginContext;
  /** As the stylesheet has it, without what follows the file. */
  address: string;
  /** The files the stylesheet is made of. */
  sheets: readonly string[];
}

/** The file that `address` means in whichever of the sheets has it. */
async function fileOf({ context, address, sheets }: Referred) {
  for (const sheet of sheets) {
    if (!readFileSync(sheet, "utf8").includes(address)) {
      continue;
    }

    const beside = path.resolve(path.dirname(sheet), address);
    const file = existsSync(beside) ? beside : (await context.resolve(address, sheet))?.id;
    if (file !== undefined && existsSync(file)) {
      return file;
    }
  }

  return undefined;
}

/**
 * Ships the file of a `url()` with modifiers. Vite 8.4 sees none that has any, so it would keep the source's address in
 * the built stylesheet and leave the file behind.
 */
export function modifiedUrls() {
  let publicFolder = "";
  return {
    name: "vscode-svelte:modified-urls",
    configResolved({ publicDir }) {
      publicFolder = publicDir;
    },
    // After the preprocessors and PostCSS, and before Vite writes the files' names where it finds its marks
    transform: {
      filter: {
        id: STYLESHEET,
        code: HAS_MODIFIED_URL
      },
      async handler(code, id) {
        const own = fileOfModule(id);
        // A plugin's virtual stylesheet is no file
        const sheets = existsSync(own) ? sheetsOf(own) : [];
        const urls = new Map<string, string>();
        for (const { groups } of code.matchAll(MODIFIED_URL)) {
          const url = groups?.["address"] ?? "";
          const [address = ""] = url.split(/[?#]/u);
          const isKnown = urls.has(url) || NO_FILE.test(url);
          if (isKnown) {
            continue;
          }

          // Beside the built stylesheet, where every public file is copied
          const isPublic = address.startsWith("/") && existsSync(path.join(publicFolder, address));
          if (isPublic) {
            urls.set(url, `.${url}`);
            continue;
          }

          const file = await fileOf({
            context: this,
            address,
            sheets
          });
          if (file === undefined) {
            this.warn(`url("${url}") in ${own} names no file, so nothing is shipped for it`);
            continue;
          }

          const reference = this.emitFile({
            type: "asset",
            name: path.basename(file),
            originalFileName: file,
            source: readFileSync(file)
          });
          urls.set(url, `__VITE_ASSET__${reference}__${url.slice(address.length)}`);
        }
        return {
          code: code.replace(MODIFIED_URL, url => urls.get(url) ?? url),
          map: null
        };
      }
    }
  } satisfies Plugin;
}
