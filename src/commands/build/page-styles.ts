import type { Plugin, Rollup } from "vite";

/** The `@import` rules of remote stylesheets that a sheet starts with; Vite puts what it cannot bundle there. */
const LEADING_IMPORTS = /^(?:\s*@(?:charset|import)\s*(?:url\((?:"[^"]*"|'[^']*'|[^"')]*)\)|"[^"]*"|'[^']*')[^;]*;)+/u;

/** The sheets as one. A browser takes an `@import` only before every other rule, so those of all sheets come first. */
function joined(sheets: readonly string[]) {
  const imports = sheets.map(sheet => LEADING_IMPORTS.exec(sheet)?.[0].trim() ?? "").filter(Boolean);
  return [...imports, ...sheets.map(sheet => sheet.replace(LEADING_IMPORTS, ""))].join("\n");
}

/**
 * Gathers the stylesheets each page imports, its own and its shared chunks', in import order into `<page>.css`, the
 * one stylesheet the page shell links; Vite splits them by chunk under hashed names. Dynamically imported chunks
 * keep their own stylesheets, which Vite loads with them.
 */
export function pageStylesPlugin(pages: readonly string[]) {
  return {
    name: "vscode-svelte:page-styles",
    enforce: "post",
    generateBundle(_options, bundle) {
      const gathered = new Set<string>();
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== "chunk" || !chunk.isEntry || !pages.includes(chunk.name)) {
          continue;
        }

        const files = stylesOf({
          chunk,
          bundle,
          seen: new Set()
        });
        if (files.length === 0) {
          continue;
        }

        this.emitFile({
          type: "asset",
          fileName: `${chunk.name}.css`,
          source: joined(files.map(file => sourceOf(bundle[file])))
        });
        for (const file of chunk.viteMetadata?.importedCss ?? []) {
          gathered.add(file);
        }
      }
      // An entry's own stylesheet now lives only in its page's
      for (const file of gathered) {
        delete bundle[file];
      }
    }
  } satisfies Plugin;
}

/** Where {@link stylesOf} gathers a chunk's stylesheets. */
interface ChunkStyles {
  chunk: Rollup.OutputChunk;
  bundle: Rollup.OutputBundle;
  /** The chunks already gathered, which a shared import reaches again. */
  seen: Set<string>;
}

/** The stylesheets of `chunk` and its static imports, dependencies first, as Vite links them for an HTML entry. */
function stylesOf({ chunk, bundle, seen }: ChunkStyles) {
  if (seen.has(chunk.fileName)) {
    return [];
  }

  seen.add(chunk.fileName);
  const imported: string[] = chunk.imports.flatMap(file => {
    const importee = bundle[file];
    return importee?.type === "chunk"
      ? stylesOf({
          chunk: importee,
          bundle,
          seen
        })
      : [];
  });
  return [...new Set([...imported, ...(chunk.viteMetadata?.importedCss ?? [])])];
}

function sourceOf(output: Rollup.OutputAsset | Rollup.OutputChunk | undefined) {
  if (output?.type !== "asset") {
    return "";
  }

  return typeof output.source === "string" ? output.source : new TextDecoder().decode(output.source);
}
