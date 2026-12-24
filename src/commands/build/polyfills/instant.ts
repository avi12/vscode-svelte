// `Date.prototype.toTemporalInstant` for a bundle that takes `Temporal` by import. Both have to come of one copy of it:
// what the method gives is then an instance of the class that the code names, and the bundle is half the size
import type { Plugin } from "vite";

import { polyfillsFor } from "#es/catalog.ts";
import type { Realm } from "#es/catalog.ts";
import { POLYFILL_PACKAGE } from "#es/polyfills.ts";

const MEMBER = "toTemporalInstant";
const USE = /\btoTemporalInstant\b/u;
const MODULE_SYNTAX = /^\s*(?:import|export)\b/mu;
/** An `import` would turn a CommonJS module into another kind; for one, {@link polyfillsFor} is asked at the end. */
const COMMONJS = /\b(?:module|exports|require)\b/u;

/** The row of the catalog for it, or `undefined` where the engine has it. */
export function instantPolyfill(target: { engine: number; realm: Realm }) {
  const [polyfill] = polyfillsFor({
    ...target,
    code: MEMBER
  });
  return polyfill;
}

/** Has each module that names the method install it, on its first line. */
export function instantTransform(polyfill: ReturnType<typeof instantPolyfill>) {
  const file = polyfill?.module.replaceAll("\\", "/");
  return {
    order: "post",
    filter: {
      code: USE,
      id: {
        exclude: POLYFILL_PACKAGE
      }
    },
    handler(code, id) {
      // A worker's script may have neither
      const isModule = MODULE_SYNTAX.test(code) || !COMMONJS.test(code);
      const isDue = file !== undefined && id !== file && isModule;
      return isDue
        ? {
            code: `import{install as installToTemporalInstant}from${JSON.stringify(file)};installToTemporalInstant();${code}`,
            map: null
          }
        : undefined;
    }
  } satisfies Plugin["transform"];
}
