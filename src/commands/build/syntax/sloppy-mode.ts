import type { Plugin } from "vite";

import type { Vite } from "#shared/vite/own-vite.ts";

import { COMMONJS_NAMES, isSloppyOnly, requiredIn } from "./sloppy-code.ts";

/** What {@link sloppyDependencies} works on. */
interface SloppyDependencies {
  vite: Vite;
  /** Whether the script may compile code as it runs, which the policy of a webview forbids. */
  canCompile?: boolean;
}

/** The names of Node that such code may read, each with what gives it in any bundle. */
const GLOBALS: Readonly<Record<string, string>> = {
  // A bundle for a browser has the one value the build puts in place of this
  process: 'typeof process === "object" ? process : { env: { NODE_ENV: process.env.NODE_ENV } }'
};

/** The module as a function that is compiled on its own, outside the strict mode of the bundle around it. */
function compiledApart({ code, required }: { code: string; required: readonly string[] }) {
  const known = required.map(source => `${JSON.stringify(source)}: () => require(${JSON.stringify(source)})`);
  const values: Readonly<Record<string, string>> = {
    exports: "exports",
    require: "source => (Object.hasOwn(required, source) ? required[source]() : require(source))",
    module: "module",
    ...Object.fromEntries(
      [...COMMONJS_NAMES, ...Object.keys(GLOBALS)]
        .filter(name => !["exports", "require", "module"].includes(name) && code.includes(name))
        .map(name => [name, GLOBALS[name] ?? name])
    )
  };
  return [
    `const required = { ${known.join(", ")} };`,
    `new Function(${Object.keys(values)
      .map(name => JSON.stringify(name))
      .join(", ")}, ${JSON.stringify(code)}).call(`,
    `  module.exports, ${Object.values(values).join(", ")}`,
    ");",
    ""
  ].join("\n");
}

/**
 * A bundle is strict throughout, as the project's own modules are. A CommonJS dependency that only runs in sloppy mode,
 * such as one that writes a global it never declares or uses `with`, is compiled on its own there; where the script may
 * not compile code, the build warns.
 */
export function sloppyDependencies({ vite, canCompile = true }: SloppyDependencies) {
  return {
    name: "vscode-svelte:sloppy-dependencies",
    transform: {
      filter: {
        id: /[\\/]node_modules[\\/].*\.c?js(?:$|\?)/u
      },
      handler(code, id) {
        const isSloppy = isSloppyOnly({
          vite,
          code
        });
        if (!isSloppy) {
          return undefined;
        }

        if (!canCompile) {
          this.warn(`${id} relies on sloppy mode, but this script runs in strict mode: the module may fail`);
          return undefined;
        }

        return {
          code: compiledApart({
            code,
            required: requiredIn({
              vite,
              code
            })
          }),
          map: null
        };
      }
    }
  } satisfies Plugin;
}
