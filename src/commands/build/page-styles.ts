import type { Plugin, Rolldown } from "vite";

import { STYLESHEET } from "#commands/build/pages/stylesheet.ts";
import { prepend } from "#commands/build/polyfills/prelude.ts";

/** The `@import` rules of remote stylesheets that a sheet starts with; Vite puts what it cannot bundle there. */
const LEADING_IMPORTS = /^(?:\s*@(?:charset|import)\s*(?:url\((?:"[^"]*"|'[^']*'|[^"')]*)\)|"[^"]*"|'[^']*')[^;]*;)+/u;
/** A stylesheet taken as text or by its address, which puts no rule into a page. */
const UNAPPLIED = /[?&](?:inline|raw|url)(?:[&=]|$)/u;
/** As Vite names an asset by default. */
const STYLESHEET_NAMES = "[name]-[hash][extname]";

/** The sheets as one. A browser takes an `@import` only before every other rule, so those of all sheets come first. */
function joined(sheets: readonly string[]) {
  const imports = sheets.map(sheet => LEADING_IMPORTS.exec(sheet)?.[0].trim() ?? "").filter(Boolean);
  return [...imports, ...sheets.map(sheet => sheet.replace(LEADING_IMPORTS, ""))].join("\n");
}

function isApplied(id: string) {
  return STYLESHEET.test(id) && !UNAPPLIED.test(id);
}

/** What each sheet starts with in the build's files, which hold several: the number of its module. */
const MARK = /\/\*!vscode-svelte-sheet:(?<sheet>\d+)\*\//gu;

/** The rules of a file as the sheets it was made of, in their order; what is ahead of the first belongs to none. */
function sheetsIn(source: string) {
  const [ahead = "", ...parts] = source.split(MARK);
  const sheets = Array.from({ length: parts.length / 2 }, (_, i) => ({
    sheet: Number(parts[i * 2]),
    rules: parts[i * 2 + 1] ?? ""
  }));
  return [
    {
      sheet: undefined,
      rules: ahead
    },
    ...sheets
  ].filter(({ rules }) => rules.trim() !== "");
}

/**
 * Has every stylesheet at the root of the output, where `<page>.css` is, as its addresses start from its folder, and
 * under a name that is no page's.
 */
function nameStylesheets(options: Rolldown.OutputOptions) {
  const { assetFileNames } = options;
  if (assetFileNames === undefined) {
    return;
  }

  options.assetFileNames = asset => {
    if (asset.names.some(name => name.endsWith(".css"))) {
      return STYLESHEET_NAMES;
    }

    return typeof assetFileNames === "function" ? assetFileNames(asset) : assetFileNames;
  };
}

/** Chunks of a build. */
interface Chunks {
  names: readonly string[];
  bundle: Rolldown.OutputBundle;
}

/** The chunks of these names. A page's scripts may import files that are none. */
function chunksNamed({ names, bundle }: Chunks) {
  return names.map(name => bundle[name]).filter(output => output?.type === "chunk");
}

/** The chunks of these names and all that they import, dependencies first; with `isLazy` what they load later too. */
function closureOf({ names, bundle, isLazy = false }: Chunks & { isLazy?: boolean }) {
  const found = new Set<Rolldown.OutputChunk>();
  const seen = new Set<Rolldown.OutputChunk>();
  function visit(chunk: Rolldown.OutputChunk) {
    if (seen.has(chunk)) {
      return;
    }

    seen.add(chunk);
    const importees = chunksNamed({
      names: isLazy ? [...chunk.imports, ...chunk.dynamicImports] : chunk.imports,
      bundle
    });
    for (const importee of importees) {
      visit(importee);
    }

    found.add(chunk);
  }

  const chunks = chunksNamed({
    names,
    bundle
  });
  for (const chunk of chunks) {
    visit(chunk);
  }

  return [...found];
}

/** The stylesheets of the chunks of these names and of all that they import, as Vite links them for an HTML entry. */
function stylesOf(chunks: Chunks) {
  return [...new Set(closureOf(chunks).flatMap(chunk => [...(chunk.viteMetadata?.importedCss ?? [])]))];
}

/** Those of the parts that `chunk` loads later, some of which it may have itself. */
function lazyStylesOf({ names, bundle }: Chunks) {
  const reached = closureOf({
    names,
    bundle,
    isLazy: true
  });
  return stylesOf({
    names: reached.flatMap(({ dynamicImports }) => dynamicImports),
    bundle
  });
}

/** What {@link evaluationOrder} walks. */
interface EntryGraph {
  context: Rolldown.PluginContext;
  /** The id of the page's own module. */
  entry: string;
}

/** The place of each module that a page's own one imports, among them all as a browser evaluates them. */
function evaluationOrder({ context, entry }: EntryGraph) {
  const places = new Map<string, number>();
  const seen = new Set<string>();
  function visit(id: string) {
    if (seen.has(id)) {
      return;
    }

    seen.add(id);
    for (const importee of context.getModuleInfo(id)?.importedIds ?? []) {
      visit(importee);
    }

    places.set(id, places.size);
  }
  visit(entry);
  return places;
}

/**
 * Code that has the page count `files` as loaded. Vite adds a link for each stylesheet of a part loaded later, unless
 * the page has one with that address, and a second copy would come after the page's own rules and beat them. A link that
 * is disabled loads nothing.
 */
function markedAsLoaded(files: readonly string[]) {
  return [
    `for (const file of ${JSON.stringify(files)}) {`,
    'const link = document.createElement("link");',
    'link.rel = "stylesheet";',
    "link.disabled = true;",
    "link.href = new URL(file, import.meta.url).href;",
    "document.head.append(link);",
    "}"
  ].join(" ");
}

/**
 * Gathers the stylesheets each page imports, its own and its shared chunks', into `<page>.css`, the one stylesheet the
 * page shell links; Vite splits them by chunk under hashed names. They are in the order the page imports them, where
 * Vite would put the shared ones first; its files are taken apart for that, by a mark ahead of each sheet. Dynamically imported chunks keep their
 * own stylesheets, which Vite loads with them.
 */
export function pageStylesPlugin(pages: readonly string[]) {
  /** The number of each stylesheet of the source, by its module. */
  const numbers = new Map<string, number>();
  return [
    {
      name: "vscode-svelte:page-styles-names",
      enforce: "post",
      config({ build }) {
        // The project's own, under either name of the option
        const output = build?.rolldownOptions?.output ?? build?.rollupOptions?.output ?? [];
        for (const options of [output].flat()) {
          nameStylesheets(options);
        }

        // One file for all pages would be no page's
        return {
          build: {
            cssCodeSplit: true
          }
        };
      }
    },
    {
      // Where Vite has compiled a sheet and not yet taken it out of the scripts
      name: "vscode-svelte:page-styles-marks",
      transform(code, id) {
        const isMarked = isApplied(id) && code.trim() !== "";
        if (!isMarked) {
          return undefined;
        }

        const number = numbers.get(id) ?? numbers.size;
        numbers.set(id, number);
        return {
          code: `/*!vscode-svelte-sheet:${number}*/${code}`,
          map: null
        };
      }
    },
    {
      name: "vscode-svelte:page-styles",
      enforce: "post",
      generateBundle(_options, bundle) {
        const chunks = chunksNamed({
          names: Object.keys(bundle),
          bundle
        });
        const gathered = new Set<string>();
        for (const chunk of chunks.filter(({ isEntry, name }) => isEntry && pages.includes(name))) {
          const own = {
            names: [chunk.fileName],
            bundle
          };
          const order = evaluationOrder({
            context: this,
            entry: chunk.facadeModuleId ?? ""
          });

          const files = stylesOf(own);
          if (files.length === 0) {
            continue;
          }

          const places = new Map([...numbers].map(([id, number]) => [number, order.get(id)]));

          /** Where the page imports a sheet; ahead of all for rules that a plugin made of none. */
          function placeOf({ sheet }: ReturnType<typeof sheetsIn>[number]) {
            return (sheet === undefined ? undefined : places.get(sheet)) ?? -1;
          }

          const sheets = files
            .flatMap(file => sheetsIn(sourceOf(bundle[file])))
            .toSorted((first, second) => placeOf(first) - placeOf(second));

          this.emitFile({
            type: "asset",
            fileName: `${chunk.name}.css`,
            source: joined(sheets.map(({ rules }) => rules))
          });
          for (const file of chunk.viteMetadata?.importedCss ?? []) {
            gathered.add(file);
          }

          const lazy = lazyStylesOf(own);
          const loaded = files.filter(file => lazy.includes(file));
          if (loaded.length > 0) {
            prepend({
              bundle,
              chunk,
              text: markedAsLoaded(loaded)
            });
          }
        }
        // An entry's own stylesheet now lives only in its page's, unless a script names its file
        const unnamed = [...gathered].filter(file => !chunks.some(({ code }) => code.includes(file)));
        for (const file of unnamed) {
          delete bundle[file];
        }
        for (const output of Object.values(bundle)) {
          const isMarked = output.type === "asset" && output.fileName.endsWith(".css");
          if (isMarked) {
            output.source = sourceOf(output).replaceAll(MARK, "");
          }
        }
      }
    }
  ] satisfies Plugin[];
}

function sourceOf(output: Rolldown.OutputAsset | Rolldown.OutputChunk | undefined) {
  if (output?.type !== "asset") {
    return "";
  }

  return typeof output.source === "string" ? output.source : new TextDecoder().decode(output.source);
}
