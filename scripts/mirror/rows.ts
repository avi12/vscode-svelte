// Everything vscode-svelte takes from intellij-svelte, as one table: a row says what is mirrored and where. A new thing to
// share is a row here, not a script
import path from "node:path";

import { copyRowOf, SIBLING } from "./copy.ts";
import { cssDataRow } from "./css-data.ts";
import { htmlDataRow } from "./html-data.ts";

const HERE = path.resolve(import.meta.dirname, "../..");

/** The import specifier of a copied sibling file in the same folder: `./name.generated.ts`. */
function sibling(pattern: string) {
  return [new RegExp(String.raw`"${pattern}([a-z-]+)\.(?:js|ts)"`, "gu"), '"./$1.generated.ts"'] as const;
}

export const MIRRORS = [
  copyRowOf({
    name: "css-drawings",
    source: path.join(SIBLING, "src/css/previews/drawings"),
    target: path.join(HERE, "src/runtime/shared/css-drawings"),
    rewrites: [
      sibling("#src/css/previews/drawings/"),
      [/"#src\/language\/pictures\/picture-font\.js"/gu, '"../pictures/picture-font.generated.ts"']
    ]
  }),
  copyRowOf({
    name: "css-values",
    source: path.join(SIBLING, "src/css/previews/values"),
    target: path.join(HERE, "src/lib/css-values"),
    exclude: ["index"],
    rewrites: [sibling("#src/css/previews/values/")]
  }),
  copyRowOf({
    name: "picture-font",
    source: path.join(SIBLING, "src/language/pictures/picture-font.ts"),
    target: path.join(HERE, "src/runtime/shared/pictures"),
    rewrites: []
  }),
  copyRowOf({
    name: "doc-links",
    source: path.join(SIBLING, "src/language/links"),
    target: path.join(HERE, "src/runtime/shared/doc-links"),
    exclude: ["index"],
    rewrites: [sibling(String.raw`\./`)]
  }),
  copyRowOf({
    name: "locate",
    source: path.join(SIBLING, "src/language/documentation/locate.ts"),
    target: path.join(HERE, "src/runtime/entrypoints/symbol-docs"),
    rewrites: []
  }),
  copyRowOf({
    name: "download-filenames",
    source: path.join(SIBLING, "src/web-apis/downloads/filename-rules.ts"),
    target: path.join(HERE, "src/web/chrome/downloads"),
    rewrites: []
  }),
  cssDataRow,
  htmlDataRow
];
