// A page's TypeScript module as JavaScript. The server takes types off and fills in defines too, but for a script that
// went through the transform its source map would then be lost, so both are done here. It is Rolldown's transform, which
// Vite's TypeScript plugin runs, without Vite, whose loading would hold up the first page
import { createRequire } from "node:module";
import path from "node:path";

import type { transformWithOxc } from "vite";

import { TSCONFIG_READER, tsconfigOf } from "#runtime/native/plugins/class-fields.ts";
import type { TsconfigReader } from "#runtime/native/plugins/class-fields.ts";

export const TYPESCRIPT = /\.m?ts$/u;

/** What is used of `rolldown/utils`, a package of Vite's own. */
interface RolldownUtils {
  transformSync: (
    file: string,
    source: string,
    options: Parameters<typeof transformWithOxc>[2] & {
      sourcemap: boolean;
      define: Record<string, string>;
    }
  ) => {
    code: string;
    map?: object;
    errors: readonly unknown[];
  };
}

const own = createRequire(import.meta.url);
const ofVite = createRequire(own.resolve("vite"));
const { transformSync }: RolldownUtils = ofVite("rolldown/utils");
const reader: TsconfigReader = ofVite(TSCONFIG_READER);

/** The `tsconfig` option for a file; `undefined` where its `tsconfig.json`, or one that it extends, cannot be read. */
function readableTsconfigOf(file: string) {
  try {
    return tsconfigOf({
      reader,
      file
    });
  } catch {
    return undefined;
  }
}

/**
 * The JavaScript of a TypeScript module, with its source map in it; `undefined` for one that does not parse, or whose
 * `tsconfig.json` does not.
 */
export function withoutTypes({
  file,
  source,
  defines
}: {
  file: string;
  source: string;
  defines: Record<string, string>;
}) {
  const tsconfig = readableTsconfigOf(file);
  if (tsconfig === undefined) {
    return undefined;
  }

  const { code, map, errors } = transformSync(file, source, {
    target: "esnext",
    sourcemap: true,
    define: defines,
    tsconfig
  });
  if (errors.length > 0) {
    return undefined;
  }

  const encoded = Buffer.from(
    JSON.stringify({
      ...map,
      // Read from the module's own address
      sources: [path.basename(file)]
    })
  ).toString("base64");
  return `${code}\n//# sourceMappingURL=data:application/json;base64,${encoded}`;
}
