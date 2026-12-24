// `import defer * as x from "./x.ts"` in development. The pages' engines parse none, so it is the plain import that a
// build makes of it, which runs the module at once
import { createRequire } from "node:module";

import type { Vite } from "#shared/vite/own-vite.ts";

const DEFERRED = /\bimport\s+defer\s*\*/u;
const PHASE = "defer";

/** The script with each deferred import a plain one, every other character in its place; as it is without one. */
export function withoutDeferral({ file, source }: { file: string; source: string }) {
  if (!DEFERRED.test(source)) {
    return source;
  }

  const vite: Vite = createRequire(import.meta.url)("vite");
  const { program } = vite.parseSync(file, source);
  return program.body
    .filter(statement => statement.type === "ImportDeclaration")
    .filter(({ phase }) => phase === PHASE)
    .reduce((code, { start }) => {
      const at = code.indexOf(PHASE, start);
      return code.slice(0, at) + " ".repeat(PHASE.length) + code.slice(at + PHASE.length);
    }, source);
}
