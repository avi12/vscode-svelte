// Imports by attribute in every build: `with { type: "text" }`, `"json"` and `"css"`. Vite reads only the extension of a
// file, so it would answer such an import with a data URL, the keys of a JSON object or an error
import { readFileSync } from "node:fs";

import type { Plugin } from "vite";

import { WITH_ATTRIBUTES, wrongAttributesIn } from "./attribute-syntax.ts";
import { importHostVite } from "./own-vite.ts";
import { projectFile } from "./project-files.ts";

/** The kinds of module an import can ask for. */
const ImportType = {
  TEXT: "text",
  JSON: "json",
  CSS: "css"
} as const;

type ImportType = (typeof ImportType)[keyof typeof ImportType];

/** The prefix by which Rollup plugins mark a module that is not a file. */
const MARK = "\0vscode-svelte:import-";
/** Ends the id, so no plugin of Vite takes the module for the stylesheet, TypeScript or asset that it was made from. */
const SCRIPT_SUFFIX = ".js";
const MODULE_ID = /^\0vscode-svelte:import-(?<type>\w+):(?<file>.*)\.js$/su;

function isImportType(type: string): type is ImportType {
  return Object.values<string>(ImportType).includes(type);
}

function readText(file: string) {
  // The decoder takes the byte order mark off, as a browser does
  return new TextDecoder().decode(readFileSync(file));
}

/** The JSON as a script: parsed when it runs, so a `__proto__` key stays data. */
function jsonModule(file: string) {
  const text = readText(file);
  try {
    JSON.parse(text);
  } catch (error) {
    throw new Error(`${file} is imported with { type: "json" }, but is no JSON`, { cause: error });
  }
  return `export default /* @__PURE__ */ JSON.parse(${JSON.stringify(text)});\n`;
}

/** The script that stands for a file. Its only export is the default one, as the standard has it. */
const SCRIPTS: Readonly<Record<ImportType, (file: string) => string>> = {
  [ImportType.TEXT]: file => `export default ${JSON.stringify(readText(file))};\n`,
  [ImportType.JSON]: jsonModule,
  // `lang.css` has Vite compile the file as a stylesheet whatever it is called, which resolves its relative urls
  [ImportType.CSS]: file =>
    [
      `import text from ${JSON.stringify(`${file.replaceAll("\\", "/")}?inline&lang.css`)};`,
      "const sheet = new CSSStyleSheet();",
      "sheet.replaceSync(text);",
      "export default sheet;",
      ""
    ].join("\n")
};

/** What the module `id` was made from, unless it is another plugin's or a file. */
function typedImportOf(id: string) {
  const { type = "", file = "" } = MODULE_ID.exec(id)?.groups ?? {};
  return isImportType(type)
    ? {
        type,
        file
      }
    : undefined;
}

/** The file behind a module that {@link importAttributes} made, or the id of any other module as it is. */
export function importedFileOf(id: string) {
  return typedImportOf(id)?.file ?? id;
}

/** What {@link importAttributes} is told of the bundle. */
interface Destination {
  /** Whether the bundle runs in a page, which has a `CSSStyleSheet`; an extension host and a worker have none. */
  isPage?: boolean;
}

/**
 * Answers `import x from "./file" with { type }` and `import("./file", { with: { type } })` as the standard does,
 * whatever the file's extension:
 *
 * - `text` is the file's text, decoded from UTF-8
 * - `json` is the parsed value, as the default export alone; an import without the attribute keeps its named exports
 * - `css` is a `CSSStyleSheet`, whose relative urls resolve from the file; a page alone has one
 *
 * Any other type stops the build and names the importing module, as does a name that such a module does not export, and
 * an `import()` whose attributes are not written in it.
 *
 * @example
 *   plugins: [importAttributes()]
 */
export function importAttributes({ isPage = true }: Destination = {}) {
  let root = "";
  function named(file: string | undefined) {
    return file === undefined
      ? "the entry"
      : projectFile({
          root,
          id: file
        });
  }

  // Without the option Rolldown gives a plugin no attributes, and one file imported in two ways is one module
  const rolldownOptions = {
    experimental: {
      importAttributes: true
    }
  };
  return {
    name: "vscode-svelte:import-attributes",
    enforce: "pre",
    config: () => ({
      build: {
        rolldownOptions
      },
      worker: {
        rolldownOptions
      }
    }),
    configResolved(config) {
      ({ root } = config);
    },
    async resolveId(source, importer, options) {
      const { type } = options.attributes;
      if (type === undefined) {
        return undefined;
      }

      if (!isImportType(type)) {
        const known = Object.values(ImportType).filter(name => name !== ImportType.CSS || isPage);
        return this.error(
          `${named(importer)} imports "${source}" with { type: ${JSON.stringify(type)} }, which is no type of import: ` +
            `use ${known.map(name => JSON.stringify(name)).join(" or ")}, or leave the attribute out`
        );
      }

      const isSheetOutsidePage = type === ImportType.CSS && !isPage;
      if (isSheetOutsidePage) {
        return this.error(
          `${named(importer)} imports "${source}" with { type: "css" }, which gives a CSSStyleSheet: only a page has ` +
            'one. Import it from a page, or as text, with { type: "text" }'
        );
      }

      const resolved = await this.resolve(source, importer, {
        ...options,
        skipSelf: true
      });
      const isBundled = resolved !== null && resolved.external === false;
      if (!isBundled) {
        return resolved;
      }

      const [file = ""] = resolved.id.split("?");
      return {
        id: `${MARK}${type}:${file}${SCRIPT_SUFFIX}`,
        // The id says it, and the bundler would otherwise make the attributes part of it
        attributes: {},
        moduleSideEffects: false
      };
    },
    load(id) {
      const typed = typedImportOf(id);
      if (typed === undefined) {
        return undefined;
      }

      const { type, file } = typed;
      this.addWatchFile(file);
      return {
        code: SCRIPTS[type](file),
        moduleType: "js"
      };
    },
    transform: {
      // As JavaScript
      order: "post",
      filter: {
        code: WITH_ATTRIBUTES,
        id: {
          exclude: /[\\/]node_modules[\\/]/u
        }
      },
      async handler(code, id) {
        const problem = wrongAttributesIn({
          vite: await importHostVite(),
          program: this.parse(code)
        });
        if (problem !== undefined) {
          this.error(`${named(id)} ${problem}`);
        }
      }
    }
  } satisfies Plugin;
}
