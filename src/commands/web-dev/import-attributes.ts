// The attributes of a module's import declarations on their way to the web runner, which decides on them as the
// desktop's evaluator does. `moduleRunnerTransform` drops them, so they travel in the specifier
import { parseAst } from "vite";
import type { ESTree } from "vite";

import { ATTRIBUTES_MARK } from "#runtime/web/protocol.ts";

/** What code without the clause cannot have. */
const CLAUSE = /\bwith\b/u;
const NO_LINE_END = /[^\n]/gu;

/** A declaration that names another module. */
type Importing = ESTree.ImportDeclaration | ESTree.ExportNamedDeclaration | ESTree.ExportAllDeclaration;

function isImporting(node: ESTree.Program["body"][number]): node is Importing {
  return ["ImportDeclaration", "ExportNamedDeclaration", "ExportAllDeclaration"].includes(node.type);
}

/**
 * The code of a module with the attributes of each declaration in its specifier, as JSON after `ATTRIBUTES_MARK`; no
 * line moves.
 */
export function keepAttributes(code: string) {
  if (!CLAUSE.test(code)) {
    return code;
  }

  let kept = "";
  let end = 0;
  for (const { source, attributes, end: declarationEnd } of parseAst(code).body.filter(isImporting)) {
    if (source === null || attributes.length === 0) {
      continue;
    }

    const byName = Object.fromEntries(
      attributes.map(({ key, value }) => [key.type === "Literal" ? key.value : key.name, value.value])
    );
    const specifier = JSON.stringify(`${source.value}${ATTRIBUTES_MARK}${JSON.stringify(byName)}`);
    const clause = code.slice(source.end, declarationEnd).replaceAll(NO_LINE_END, "");
    kept += `${code.slice(end, source.start)}${specifier};${clause}`;
    end = declarationEnd;
  }
  return kept + code.slice(end);
}
