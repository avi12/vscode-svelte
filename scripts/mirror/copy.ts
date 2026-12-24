// A mirror that copies files of the sibling repository, the one home of the code, with the import specifiers of its
// folder rewritten to this one's. The copy is never edited here: a fix goes upstream and comes back through `gen:mirror`
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { headerOf } from "#generate";

/** The checkout of intellij-svelte beside this repository. */
export const SIBLING = path.resolve(import.meta.dirname, "../../../intellij-svelte");
const GENERATED = ".generated.ts";
const TS_EXTENSION = /\.ts$/u;

/** One or more folders or files of intellij-svelte copied into a folder of this repository. */
interface CopyRow {
  name: string;
  /** Absolute: each a file, or a folder of which every `.ts` that is not a test is copied. */
  source: string | readonly string[];
  /** Absolute folder the `*.generated.ts` copies are written to. */
  target: string;
  /** The names left out, without the extension. */
  exclude?: readonly string[];
  /** Each import specifier of the copied code that names a sibling file, rewritten to the copy's name. */
  rewrites: readonly (readonly [RegExp, string])[];
}

function readdirSyncSafe(folder: string) {
  try {
    return readdirSync(folder);
  } catch {
    return undefined;
  }
}

/** The files each source stands for, as the folder they are in and their names. */
function filesOf({ source, exclude = [] }: CopyRow) {
  return [source].flat().flatMap(each => {
    const listed = readdirSyncSafe(each);
    const folder = listed === undefined ? path.dirname(each) : each;
    return (listed ?? [path.basename(each)])
      .filter(
        name => name.endsWith(".ts") && !name.endsWith(".test.ts") && !exclude.includes(name.replace(TS_EXTENSION, ""))
      )
      .map(name => ({
        folder,
        name
      }));
  });
}

const IMPORT_LINE = /^import [^\n]* from "(?<from>[^"]+)";\n/u;

/** The code with its leading single-line imports in the order the formatter writes them, by what they import from. */
function withSortedImports(code: string) {
  interface Import {
    from: string;
    line: string;
  }
  const imports: Import[] = [];
  let rest = code;
  for (let match = IMPORT_LINE.exec(rest); match?.groups?.["from"] !== undefined; match = IMPORT_LINE.exec(rest)) {
    imports.push({
      from: match.groups["from"],
      line: match[0]
    });
    rest = rest.slice(match[0].length);
  }

  const sorted = imports.toSorted((first, second) => first.from.localeCompare(second.from, "en"));
  return sorted.map(({ line }) => line).join("") + rest;
}

/** Turns a copy row into what `runGenerator` takes. */
export function copyRowOf(row: CopyRow) {
  function outputs() {
    return new Map(
      filesOf(row).map(({ folder, name }) => {
        let code = readFileSync(path.join(folder, name), "utf8");
        for (const [pattern, replacement] of row.rewrites) {
          code = code.replaceAll(pattern, replacement);
        }

        const header = headerOf({
          command: "gen:mirror",
          source: `intellij-svelte's ${path.relative(SIBLING, path.join(folder, name)).replaceAll("\\", "/")}`
        });
        return [path.join(row.target, name.replace(TS_EXTENSION, GENERATED)), `${header}\n${withSortedImports(code)}`];
      })
    );
  }

  return {
    name: row.name,
    source: row.source,
    outputs,
    leftovers() {
      const wanted = new Set(outputs().keys());
      return existsSync(row.target)
        ? readdirSync(row.target)
            .filter(name => name.endsWith(GENERATED))
            .map(name => path.join(row.target, name))
            .filter(file => !wanted.has(file))
        : [];
    }
  };
}
