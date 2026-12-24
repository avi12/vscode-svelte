// `import defer * as x from "./x.ts"` and `import.defer("./x.ts")` in development. The pages' engines parse none, so it is the plain import that a
// build makes of it, which runs the module at once
import { createRequire } from "node:module";

import type { ESTree } from "vite";

import type { Vite } from "#shared/vite/own-vite.ts";

const DEFERRED = /\bimport\s+defer\s*\*|\bimport\s*\.\s*defer\s*\(/u;
const PHASE = "defer";

/** The script with each deferred import a plain one, every other character in its place; as it is without one. */
export function withoutDeferral({ file, source }: { file: string; source: string }) {
  if (!DEFERRED.test(source)) {
    return source;
  }

  const vite: Vite = createRequire(import.meta.url)("vite");
  const { program } = vite.parseSync(file, source);
  let code = source;
  function blank({ text, from }: { text: string; from: number }) {
    const start = code.indexOf(text, from);
    code = code.slice(0, start) + " ".repeat(text.length) + code.slice(start + text.length);
  }

  for (const statement of program.body) {
    if (statement.type === "ImportDeclaration" && statement.phase === PHASE) {
      blank({
        text: PHASE,
        from: statement.start
      });
    }
  }

  function visitImport({ phase, start }: ESTree.ImportExpression) {
    if (phase === PHASE) {
      blank({
        text: ".",
        from: start
      });
      blank({
        text: PHASE,
        from: start
      });
    }
  }

  new vite.Visitor({ ImportExpression: visitImport }).visit(program);
  return code;
}
