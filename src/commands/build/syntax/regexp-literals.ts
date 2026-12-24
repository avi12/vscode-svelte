// What a regular expression literal may hold that Node of VS Code's older remote hosts cannot parse, or Safari, where
// vscode.dev may be open. A literal an engine cannot parse is a syntax error of the whole bundle, so the extension would
// not even start there

import type { ESTree, Plugin } from "vite";

import { firstVersionWith } from "#commands/build/polyfills/report.ts";
import { oldestEnginesOf } from "#shared/engines/oldest-engines.ts";
import type { Vite } from "#shared/vite/own-vite.ts";
import { projectFile } from "#shared/vite/project-files.ts";

/** The Chrome version whose V8 first had both `(?i:…)` and a name that several alternatives share. */
const FIRST_V8 = 125;
/** The Safari that first had `(?i:…)`; every one that `targetsFor` names has the other. */
const FIRST_SAFARI = 26;

/** The names of the syntax, for a message. */
const Syntax = {
  MODIFIERS: "a flag for a part of it, `(?i:…)`",
  DUPLICATE_NAMES: "one group name in several alternatives"
} as const;
type NewSyntax = (typeof Syntax)[keyof typeof Syntax];

/** What a file that holds neither never has, so it is not looked into. */
const MAY_HOLD = /\(\?(?:[ims]+(?:-[ims]*)?|-[ims]+):|\(\?<[^=!]/u;

const ESCAPES = /\\./gsu;
const CHARACTER_CLASS = /\[[^\]]*\]/gu;
/** With the `v` flag a class may hold others, so those without one inside go first. */
const INNERMOST_CLASS = /\[[^[\]]*\]/gu;
const MODIFIERS = /\(\?(?:[ims]+(?:-[ims]*)?|-[ims]+):/u;
const GROUP_NAME = /\(\?<(?![=!])([^>]+)>/gu;

interface Literal {
  pattern: string;
  flags: string;
}

/** The pattern without what only looks like a group: escaped characters and those of a class. */
function groupsOf({ pattern, flags }: Literal) {
  const plain = pattern.replaceAll(ESCAPES, "");
  if (!flags.includes("v")) {
    return plain.replaceAll(CHARACTER_CLASS, "");
  }

  let groups = plain;
  for (let before = ""; before !== groups;) {
    before = groups;
    groups = groups.replaceAll(INNERMOST_CLASS, "");
  }
  return groups;
}

/** The syntax of a regular expression that V8 before {@link FIRST_V8} refuses, if it holds any. */
export function newSyntaxOf(literal: Literal) {
  const groups = groupsOf(literal);
  if (MODIFIERS.test(groups)) {
    return Syntax.MODIFIERS;
  }

  const names = [...groups.matchAll(GROUP_NAME)].map(([, name]) => name);
  return new Set(names).size < names.length ? Syntax.DUPLICATE_NAMES : undefined;
}

/** What {@link unknownIn} reads. */
interface ParsedModule {
  vite: Vite;
  program: ESTree.Program;
}

interface UnknownLiteral {
  node: ESTree.RegExpLiteral;
  syntax: NewSyntax;
}

/** Every regular expression literal of a module that V8 before {@link FIRST_V8} refuses. */
function unknownIn({ vite, program }: ParsedModule) {
  const found: UnknownLiteral[] = [];
  function visitLiteral(node: ESTree.Node) {
    const isRegExp = node.type === "Literal" && "regex" in node;
    const syntax = isRegExp ? newSyntaxOf(node.regex) : undefined;
    if (isRegExp && syntax !== undefined) {
      found.push({
        node,
        syntax
      });
    }
  }

  new vite.Visitor({ Literal: visitLiteral }).visit(program);
  return found;
}

/** What {@link regexpLiterals} works on. */
interface RegexpLiterals {
  vite: Vite;
  /** The extension folder. */
  root: string;
  /** Whether a web worker runs the bundle, which on vscode.dev is of any browser. */
  isWeb?: boolean;
}

/** Which engine lacks the syntax, and what to do about it. */
function lackingEngine({ isWeb }: { isWeb: boolean }) {
  if (isWeb) {
    return (
      `Safari knows from version ${FIRST_SAFARI}. In an older one, where vscode.dev may be open, it throws where it is ` +
      "used: write it another way"
    );
  }

  const since = firstVersionWith({
    chrome: FIRST_V8,
    engine: "remoteV8"
  });
  return (
    `the Node of a remote window (WSL, SSH, a container) knows from VS Code ${since}. In an older one it throws where ` +
    `it is used: raise \`engines.vscode\` to ^${since}, or write it another way`
  );
}

/**
 * For an extension that a remote host may run whose Node lacks the syntax, or an older Safari: such a literal becomes a
 * call of the constructor, which fails where it runs and not where the bundle is read, and the build warns of it.
 */
export function regexpLiterals({ vite, root, isWeb = false }: RegexpLiterals) {
  const isKnown = !isWeb && oldestEnginesOf(root).nodeV8 >= FIRST_V8;
  if (isKnown) {
    return null;
  }

  const lacking = lackingEngine({ isWeb });
  return {
    name: "vscode-svelte:regexp-literals",
    transform: {
      // Once TypeScript is compiled away
      order: "post",
      filter: {
        code: MAY_HOLD
      },
      handler(_code, id, { ast, magicString }) {
        if (ast === undefined || magicString === undefined) {
          return undefined;
        }

        const file = projectFile({
          root,
          id
        });
        const unknown = unknownIn({
          vite,
          program: ast
        }).filter(({ syntax }) => !isWeb || syntax === Syntax.MODIFIERS);
        // A pattern written twice in a file is named once
        const warnings: Set<string> = new Set();
        for (const { node, syntax } of unknown) {
          const { pattern, flags } = node.regex;
          const call = `new globalThis.RegExp(${JSON.stringify(pattern)}, ${JSON.stringify(flags)})`;
          // Not by its bare name, which a variable around it may have taken. One that nothing reads is left out
          magicString.overwrite(node.start, node.end, `(/* @__PURE__ */ ${call})`);
          warnings.add(`${file}: /${pattern}/${flags} has ${syntax}, which ${lacking}`);
        }

        for (const warning of warnings) {
          this.warn(warning);
        }

        return magicString.hasChanged() ? { code: magicString } : undefined;
      }
    }
  } satisfies Plugin;
}
