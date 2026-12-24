// What `build` compiles for an older V8, done to the host modules when `dev` runs on one: the Node of a remote window
// before VS Code 1.123 refuses `using` and the newest regular expressions, and with them the whole module

import { createRequire } from "node:module";
import path from "node:path";

import type { ESTree, Plugin, Rolldown } from "vite";

import { importFromFolder } from "#runtime/host/import-from-folder.ts";

import type { Vite } from "./compile-parts/container.ts";

/** The Chrome whose V8 first had `using`, which came after everything else compiled here. */
const FIRST_COMPLETE_CHROME = 134;
/** V8 12.4 is that of Chrome 124. */
const CHROMES_PER_MAJOR = 10;
/** What a module without either never has, so it stays as it is. */
const MAY_USE = /\busing\b/u;
const MAY_HOLD_GROUP = /\(\?/u;

/** The Chrome version that a V8 came with. */
function chromeOf(v8Version: string) {
  const [major, minor] = v8Version.split(".").map(Number);
  return Number(major) * CHROMES_PER_MAJOR + Number(minor);
}

/** Whether a V8, that of this process unless another is named, refuses syntax that `build` compiles. */
export function lacksSyntax(v8Version = process.versions.v8) {
  return chromeOf(v8Version) < FIRST_COMPLETE_CHROME;
}

/** Whether this process's V8 reads a regular expression literal. */
function isReadable({ pattern, flags }: ESTree.RegExpLiteral["regex"]) {
  try {
    return new RegExp(pattern, flags) instanceof RegExp;
  } catch {
    return false;
  }
}

interface OlderEngine {
  vite: Vite;
  /** Where Vite is installed. */
  viteFolder: string;
  v8Version: string;
  /** Tells the literals the engine reads; asks this process's V8, which is the host's, by default. */
  canRead?: typeof isReadable;
}

/**
 * The plugins that compile what the V8 refuses, after every other one: `using`, and each regular expression literal,
 * which becomes a call of the constructor, so it throws where it runs and not where the module is read.
 */
export async function olderEnginePlugins({ vite, viteFolder, v8Version, canRead = isReadable }: OlderEngine) {
  const viteFile = createRequire(path.join(viteFolder, "package.json")).resolve("vite");
  const rolldown: Pick<typeof Rolldown, "RolldownMagicString"> = await importFromFolder({
    specifier: "rolldown",
    folder: path.dirname(viteFile)
  });

  function refusedIn(code: string) {
    // What does not parse is no script, or the server says why
    const { program, errors } = vite.parseSync("module.js", code);
    const found: ESTree.RegExpLiteral[] = [];
    function visitLiteral(node: ESTree.Node) {
      const isRefused = node.type === "Literal" && "regex" in node && !canRead(node.regex);
      if (isRefused) {
        found.push(node);
      }
    }

    if (errors.length === 0) {
      new vite.Visitor({ Literal: visitLiteral }).visit(program);
    }

    return found;
  }

  return [
    {
      name: "vscode-svelte:older-engine-regexps",
      enforce: "post",
      transform: {
        order: "post",
        filter: {
          code: MAY_HOLD_GROUP
        },
        handler(code, id) {
          const refused = refusedIn(code);
          if (refused.length === 0) {
            return undefined;
          }

          const edited = new rolldown.RolldownMagicString(code);
          for (const { start, end, regex } of refused) {
            const { pattern, flags } = regex;
            // Not by its bare name, which a variable around it may have taken
            edited.overwrite(
              start,
              end,
              `(new globalThis.RegExp(${JSON.stringify(pattern)}, ${JSON.stringify(flags)}))`
            );
            this.warn(
              `${id}: V8 ${v8Version} of this window cannot read /${pattern}/${flags}, which throws where it is used`
            );
          }
          return {
            code: edited.toString(),
            // As text: Vite copies a map's own members, and rolldown's has them on its prototype
            map: edited
              .generateMap({
                source: id,
                hires: "boundary"
              })
              .toString()
          };
        }
      }
    },
    {
      name: "vscode-svelte:older-engine-using",
      enforce: "post",
      transform: {
        order: "post",
        filter: {
          code: MAY_USE
        },
        async handler(code, id) {
          if (vite.parseSync("module.js", code).errors.length > 0) {
            return undefined;
          }

          const { code: compiled, map } = await vite.transformWithOxc(code, id, {
            lang: "js",
            target: `chrome${chromeOf(v8Version)}`,
            tsconfig: false
          });
          return {
            code: compiled,
            map: map ?? null
          };
        }
      }
    }
  ] satisfies Plugin[];
}
