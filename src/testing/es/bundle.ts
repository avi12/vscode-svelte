// Bundles code as a build does, minified, for what the catalog of polyfills says of finished code
import assert from "node:assert/strict";

import { build } from "vite";

import type { ImportedGlobal } from "#es/polyfills.ts";

const ENTRY = "virtual:es-test";
const RESOLVED = `\0${ENTRY}`;

interface Source {
  /** The entry module's code, whose imports are absolute paths or packages. */
  source: string;
  /** The globals that the code takes by import. */
  globals?: readonly ImportedGlobal[];
}

/** The one chunk that the code and all it imports become. */
export async function bundled({ source, globals = [] }: Source) {
  const result = await build({
    configFile: false,
    logLevel: "silent",
    root: import.meta.dirname,
    plugins: [
      {
        name: "es-test-entry",
        resolveId: id => (id === ENTRY ? RESOLVED : undefined),
        load: id => (id === RESOLVED ? source : undefined)
      }
    ],
    build: {
      write: false,
      minify: true,
      target: "esnext",
      modulePreload: false,
      rolldownOptions: {
        input: ENTRY,
        output: {
          format: "es",
          codeSplitting: false
        },
        transform: {
          inject: Object.fromEntries(globals.map(({ name, module }) => [name, [module, name]]))
        }
      }
    }
  });
  const [output] = [result].flat();
  assert.ok(output && "output" in output);
  const [chunk] = output.output;
  return chunk.code;
}
