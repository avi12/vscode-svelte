// Tells the CommonJS that runs only outside strict mode, as some packages from before ES modules do
import { Script } from "node:vm";

import type { ESTree } from "vite";

import { LEADING_COMMENTS } from "#shared/vite/comments.ts";
import type { Vite } from "#shared/vite/own-vite.ts";

/** The directive after nothing but comments. */
const STRICT_START = new RegExp(String.raw`^${LEADING_COMMENTS}["']use strict["']`, "u");
/** What the parser takes the language from. */
const MODULE_NAME = "module.cjs";
/** What Node wraps a CommonJS module in. */
export const COMMONJS_NAMES = ["exports", "require", "module", "__filename", "__dirname"] as const;

/** The nodes one step inside a pattern, which bind or assign the names of it. */
function partsOf(pattern: ESTree.Node) {
  switch (pattern.type) {
    case "ObjectPattern":
      return pattern.properties;
    case "Property":
      return [pattern.value];
    case "ArrayPattern":
      return pattern.elements;
    case "AssignmentPattern":
      return [pattern.left];
    case "RestElement":
      return [pattern.argument];
    default:
      return [];
  }
}

/** The names that the patterns bind or assign. */
function namesIn(patterns: readonly (ESTree.Node | null)[]) {
  const names: string[] = [];
  const pending = [...patterns];
  for (const pattern of pending) {
    if (pattern?.type === "Identifier") {
      names.push(pattern.name);
    } else if (pattern !== null) {
      pending.push(...partsOf(pattern));
    }
  }
  return names;
}

/** Whether the code compiles as CommonJS, with or without strict mode. An ES module does not. */
function isSyntax({ code, isStrict }: { code: string; isStrict: boolean }) {
  try {
    void new Script(`(function (${COMMONJS_NAMES.join(", ")}) { ${isStrict ? '"use strict";' : ""}${code}\n})`);
    return true;
  } catch {
    return false;
  }
}

/**
 * Whether the code writes a global that nothing declares, or reads the global object as the `this` of a function it
 * calls at once. A name declared anywhere in the module counts as declared, so the answer may miss one of a few.
 */
function usesSloppyScope({ vite, program }: { vite: Vite; program: ESTree.Program }) {
  const declared = new Set<string>(COMMONJS_NAMES);
  const written = new Set<string>();
  const calledAtOnce = new Set<ESTree.Node>();
  /** The functions around the visited node, each with a `this` of its own. */
  const functions: ESTree.Node[] = [];
  let isGlobalThisRead = false;

  function declare(...patterns: (ESTree.Node | null)[]) {
    for (const name of namesIn(patterns)) {
      declared.add(name);
    }
  }

  function write(target: ESTree.Node) {
    for (const name of namesIn([target])) {
      written.add(name);
    }
  }

  function declareId({ id }: ESTree.VariableDeclarator | ESTree.Class) {
    declare(id);
  }

  function declareCaught({ param }: ESTree.CatchClause) {
    declare(param);
  }

  function declareParameters({ params }: ESTree.ArrowFunctionExpression) {
    declare(...params);
  }

  function writeLeft({ left }: ESTree.AssignmentExpression | ESTree.ForInStatement | ESTree.ForOfStatement) {
    write(left);
  }

  function writeArgument({ argument }: ESTree.UpdateExpression) {
    write(argument);
  }

  function enter(node: ESTree.Function) {
    declare(node.id, ...node.params);
    functions.push(node);
  }

  function leave() {
    functions.pop();
  }

  function visitCall({ callee }: ESTree.CallExpression) {
    calledAtOnce.add(callee);
  }

  function visitThis() {
    const own = functions.at(-1);
    isGlobalThisRead ||= own !== undefined && calledAtOnce.has(own);
  }

  new vite.Visitor({
    VariableDeclarator: declareId,
    ClassDeclaration: declareId,
    ClassExpression: declareId,
    CatchClause: declareCaught,
    ArrowFunctionExpression: declareParameters,
    FunctionDeclaration: enter,
    "FunctionDeclaration:exit": leave,
    FunctionExpression: enter,
    "FunctionExpression:exit": leave,
    AssignmentExpression: writeLeft,
    UpdateExpression: writeArgument,
    ForInStatement: writeLeft,
    ForOfStatement: writeLeft,
    CallExpression: visitCall,
    ThisExpression: visitThis
  }).visit(program);
  return isGlobalThisRead || [...written].some(name => !declared.has(name) && !(name in globalThis));
}

/** Whether a dependency's code is CommonJS that strict mode would stop from loading or running. */
export function isSloppyOnly({ vite, code }: { vite: Vite; code: string }) {
  if (STRICT_START.test(code)) {
    return false;
  }

  // The engine tells so in a fraction of the time that a syntax tree takes, which only CommonJS needs then
  const isStrictSyntax = isSyntax({
    code,
    isStrict: true
  });
  if (!isStrictSyntax) {
    return isSyntax({
      code,
      isStrict: false
    });
  }

  const { program } = vite.parseSync(MODULE_NAME, code, {
    sourceType: "commonjs",
    preserveParens: false
  });
  return usesSloppyScope({
    vite,
    program
  });
}

/** The modules that code asks for by a literal, each of which a bundler finds only in code of its own. */
export function requiredIn({ vite, code }: { vite: Vite; code: string }) {
  const { program } = vite.parseSync(MODULE_NAME, code, { sourceType: "commonjs" });
  const required = new Set<string>();
  function visitCall({ callee, arguments: [source] }: ESTree.CallExpression) {
    const isLiteral =
      callee.type === "Identifier" &&
      callee.name === "require" &&
      source?.type === "Literal" &&
      typeof source.value === "string";
    if (isLiteral) {
      required.add(source.value);
    }
  }

  new vite.Visitor({ CallExpression: visitCall }).visit(program);
  return [...required];
}
