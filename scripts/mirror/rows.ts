// Everything vscode-svelte takes from intellij-svelte, as one table: a row says what is mirrored and where. A new thing to
// share is a row here, not a script
import path from "node:path";

import { copyRowOf, SIBLING } from "./copy.ts";
import { cssDataRow } from "./css-data.ts";
import { htmlDataRow } from "./html-data.ts";

const HERE = path.resolve(import.meta.dirname, "../..");
const SHARED = path.join(HERE, "src/runtime/shared");
const PREVIEWS = path.join(SIBLING, "src/css/previews");

/** The import specifier of a copied sibling file in the same folder: `./name.generated.ts`. */
function sibling(pattern: string) {
  return [new RegExp(String.raw`"${pattern}([a-z-]+)\.(?:js|ts)"`, "gu"), '"./$1.generated.ts"'] as const;
}

/** The import specifiers of the files of a folder under `src/`, pointed at where their copies are. */
function copiedTo({ folder, target }: { folder: string; target: string }) {
  return [
    new RegExp(String.raw`"#src/${folder}/([a-z-]+)\.js"`, "gu"),
    `"#runtime/shared/${target}/$1.generated.ts"`
  ] as const;
}

/** The folders of `src/css/previews/` that read a value, and the folder under `src/runtime/shared/` of each one's copy. */
const READER_FOLDERS: ReadonlyMap<string, string> = new Map([
  ["syntax", "css-values/syntax"],
  ["colors", "css-values/colors"],
  ["numbers", "css-values/numbers"],
  ["values/gradient", "css-values/gradient"],
  ["values/shapes", "css-values/shapes"],
  ["values/transform", "css-values/transform"]
]);

/** Every import between the files about CSS, whichever row copies the file it names. */
const CSS_IMPORTS = [
  ...[
    ...READER_FOLDERS,
    ["drawings/boxes", "css-drawings/boxes"] as const,
    ["drawings", "css-drawings"] as const,
    ["values", "css-values"] as const
  ].map(([folder, target]) =>
    copiedTo({
      folder: `css/previews/${folder}`,
      target
    })
  ),
  [/"#src\/css\/previews\/context\.js"/gu, '"#runtime/shared/css-values/context.generated.ts"'] as const,
  copiedTo({
    folder: "css/custom-properties/generated",
    target: "css-custom-properties"
  }),
  copiedTo({
    folder: "css/custom-properties",
    target: "css-custom-properties"
  }),
  copiedTo({
    folder: "language/pictures",
    target: "pictures"
  })
];

export const MIRRORS = [
  copyRowOf({
    name: "css-drawings",
    source: path.join(PREVIEWS, "drawings"),
    target: path.join(SHARED, "css-drawings"),
    rewrites: CSS_IMPORTS
  }),
  copyRowOf({
    name: "css-drawings/boxes",
    source: path.join(PREVIEWS, "drawings/boxes"),
    target: path.join(SHARED, "css-drawings/boxes"),
    rewrites: CSS_IMPORTS
  }),
  copyRowOf({
    name: "css-values",
    source: [path.join(PREVIEWS, "values"), path.join(PREVIEWS, "context.ts")],
    target: path.join(SHARED, "css-values"),
    exclude: ["index"],
    rewrites: CSS_IMPORTS
  }),
  ...[...READER_FOLDERS].map(([folder, target]) =>
    copyRowOf({
      name: target,
      source: path.join(PREVIEWS, folder),
      target: path.join(SHARED, target),
      rewrites: CSS_IMPORTS
    })
  ),
  copyRowOf({
    name: "css-custom-properties",
    source: [
      path.join(SIBLING, "src/css/custom-properties"),
      path.join(SIBLING, "src/css/custom-properties/generated/property-types.ts"),
      path.join(PREVIEWS, "custom/var-value-hints.ts")
    ],
    target: path.join(SHARED, "css-custom-properties"),
    exclude: ["define", "completion", "page"],
    rewrites: [
      ...CSS_IMPORTS,
      [/"#src\/protocol\/areas\/language\/insight\/diagnostics\.js"/gu, '"./diagnostic.ts"'],
      [/"#src\/protocol\/areas\/language\/insight\/inlays\.js"/gu, '"./inlay.ts"']
    ]
  }),
  copyRowOf({
    name: "picture-font",
    source: path.join(SIBLING, "src/language/pictures/picture-font.ts"),
    target: path.join(SHARED, "pictures"),
    rewrites: []
  }),
  copyRowOf({
    name: "doc-links",
    source: [
      path.join(SIBLING, "src/language/links"),
      path.join(SIBLING, "src/language/links/generated/member-pages.ts")
    ],
    target: path.join(SHARED, "doc-links"),
    exclude: ["index"],
    rewrites: [sibling(String.raw`\./`), sibling(String.raw`\./generated/`)]
  }),
  copyRowOf({
    name: "locate",
    source: ["locate", "css-symbol", "symbol-kind"].map(name =>
      path.join(SIBLING, `src/language/documentation/${name}.ts`)
    ),
    target: path.join(HERE, "src/runtime/entrypoints/symbol-docs"),
    rewrites: [...CSS_IMPORTS, sibling(String.raw`\./`)]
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
