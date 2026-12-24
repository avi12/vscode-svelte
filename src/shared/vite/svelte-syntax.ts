// Has the extension's Svelte take every finished JavaScript feature. Svelte (5.63 included) asks its parser, acorn, for
// ES2025, in which `using` and `await using` are syntax errors; everything after the parser handles them. A module hook
// raises that one number as Svelte loads, in the build that `@sveltejs/vite-plugin-svelte` compiles in and in both
// threads that compile for `dev`. `svelte-check` and the editor's Svelte language server load the extension's Svelte in
// a process of their own, where the one thing of the extension that runs is its Vite config: `latestSyntax()` there does
// the same. This file is an export for that, so once published it is one JavaScript file (`vscode-dev release
// bin-modules` writes it), which imports no other file of the package.
//
// One place stays closed: the top level of a component's instance script. What is opened there would be closed as soon
// as the component is set up, not when it goes away (sveltejs/svelte#16192), so it is an error that says what to do.
import { existsSync, readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";

import type { CompileResult } from "svelte/compiler";
import * as z from "zod/mini";

/** The first ECMAScript version, as acorn counts them, with `using`. */
const USING_VERSION = 17;
/** Svelte's compiler as ES modules, its entry and its parser, and as the one CommonJS file `require` gets. */
const MODULE_ENTRY = /\/svelte\/src\/compiler\/index\.js$/u;
const MODULE_PARSER = /\/svelte\/src\/compiler\/phases\/1-parse\/acorn\.js$/u;
const BUNDLE = /\/svelte\/compiler\/index\.js$/u;
/** The parser's file, from the entry's. */
const PARSER_FILE = "./phases/1-parse/acorn.js";
/** How Svelte asks acorn for a version. */
const ASKED_VERSION = /(?<=\becmaVersion:\s*)(?:\d+|["']latest["'])/gu;
/** The two functions that compile, as the ES module and as the CommonJS one export them. */
const COMPILING = ["compile", "compileModule"];
/** Where Svelte's module finds what checks its compiler, as it cannot import from here. */
const CHECKED = "vscode-svelte.checkedCompiler";
const USING_WORD = /\busing\b/u;
/** How many lines an error quotes on each side of its own. */
const QUOTED_LINES = 2;

/** One of Svelte's two compiling functions, `compile` and `compileModule`. */
export type Compile = (source: string, options: { filename?: string }) => CompileResult;

/** What the check reads of a compiled component's syntax tree. */
const treeSchema = z.object({
  instance: z.nullish(
    z.object({
      content: z.object({
        body: z.array(
          z.object({
            start: z.number(),
            end: z.number(),
            kind: z.optional(z.string())
          })
        )
      })
    })
  )
});

const state = {
  isWarned: false
};

function warnOnce(reason: string) {
  if (!state.isWarned) {
    state.isWarned = true;
    console.warn(`vscode-svelte does not know this Svelte (${reason}), so \`using\` may not work in its files`);
  }
}

/** The line, from 1, and the column, from 0, of a character, as Svelte's errors count them. */
function placeOf({ source, character }: { source: string; character: number }) {
  const lines = source.slice(0, character).split("\n");
  return {
    line: lines.length,
    column: lines.at(-1)?.length ?? 0,
    character
  };
}

/** The lines around a place, quoted as Svelte's own errors quote them, which its Vite plugin reads. */
function frameOf({ source, line, column }: { source: string; line: number; column: number }) {
  const first = Math.max(0, line - 1 - QUOTED_LINES);
  const quoted = source.split("\n").slice(first, line + QUOTED_LINES);
  const digits = String(first + quoted.length).length;
  return quoted
    .flatMap((text, i) => {
      const lineNumber = first + i + 1;
      const pointer = `${" ".repeat(digits + ": ".length + column)}^`;
      return [`${String(lineNumber).padStart(digits)}: ${text}`, ...(lineNumber === line ? [pointer] : [])];
    })
    .join("\n");
}

/** Refuses a component whose instance script opens a resource at its top level, with an error like Svelte's own. */
function refuseTopLevelUsing({
  source,
  ast,
  filename
}: {
  source: string;
  ast: unknown;
  filename: string | undefined;
}) {
  const { data: tree } = z.safeParse(treeSchema, ast);
  const opened = tree?.instance?.content.body.find(({ kind }) => kind === "using" || kind === "await using");
  if (opened === undefined) {
    return;
  }

  // Svelte counts from after a byte order mark
  const text = source.replace(/^\uFEFF/u, "");
  const start = placeOf({
    source: text,
    character: opened.start
  });
  // winui-svelte's words, so that an author reads one thing in both
  const message = [
    `\`${opened.kind}\` at the top level of a component is disposed as soon as the component is set up`,
    `(line ${start.line}): make the resource in an $effect that returns its cleanup, or write \`${opened.kind}\` inside`,
    "the function that needs it"
  ].join(" ");
  throw Object.assign(new Error(message), {
    name: "CompileError",
    code: "using_at_top_level",
    filename,
    start,
    end: placeOf({
      source: text,
      character: opened.end
    }),
    position: [opened.start, opened.end],
    frame: frameOf({
      source: text,
      ...start
    })
  });
}

/** One of Svelte's compiling functions with the check of what its components open. */
function checkedCompiler(compile: Compile) {
  return (...[source, options]: Parameters<Compile>) => {
    const compiled = compile(source, options);
    if (USING_WORD.test(source)) {
      refuseTopLevelUsing({
        source,
        ast: compiled.ast,
        filename: options.filename
      });
    }

    return compiled;
  };
}

/** Svelte's parser with the version it asks acorn for raised, where it is a lower one. */
function withRaisedVersion(source: string) {
  if (source.search(ASKED_VERSION) === -1) {
    warnOnce("it asks its parser for no ECMAScript version");
  }

  return source.replace(ASKED_VERSION, asked => (Number(asked) < USING_VERSION ? String(USING_VERSION) : asked));
}

/** Svelte's entry with its compiling functions checked: `place` is where the module holds one by its name. */
function withCheck({ source, isDeclared, place }: { source: string; isDeclared: boolean; place: string }) {
  if (!isDeclared) {
    warnOnce("its compile function is declared in another way");
    return source;
  }

  const checks = COMPILING.map(name => `${place}${name} = globalThis[Symbol.for("${CHECKED}")](${place}${name});`);
  return `${source}\n;${checks.join("\n")}`;
}

/** A module of Svelte's compiler with what it needs changed; `undefined` for any other module. */
function changed(url: string) {
  if (MODULE_PARSER.test(url)) {
    return withRaisedVersion(readFileSync(new URL(url), "utf8"));
  }

  if (MODULE_ENTRY.test(url)) {
    if (!existsSync(new URL(PARSER_FILE, url))) {
      warnOnce("its parser is in another file");
    }

    const source = readFileSync(new URL(url), "utf8");
    return withCheck({
      source,
      // Only a declared function can be assigned anew under its export
      isDeclared: COMPILING.every(name => source.includes(`export function ${name}(`)),
      place: ""
    });
  }

  if (BUNDLE.test(url)) {
    const source = readFileSync(new URL(url), "utf8");
    return withCheck({
      source: withRaisedVersion(source),
      isDeclared: COMPILING.every(name => source.includes(`.${name}=`)),
      place: "exports."
    });
  }

  return undefined;
}

/**
 * Has the CommonJS compilers that this thread loaded already do what one that it loads now does. Whoever has one calls
 * its functions through what the module exports, so that object stays and gets them.
 */
function renewLoaded() {
  const load = createRequire(import.meta.url);
  for (const [file, loaded] of Object.entries(load.cache)) {
    const isCompiler = loaded !== undefined && BUNDLE.test(file.replaceAll("\\", "/"));
    if (isCompiler) {
      delete load.cache[file];
      Object.assign(loaded.exports, load(file));
      load.cache[file] = loaded;
    }
  }
}

/**
 * Has every Svelte compiler of this thread accept `using` and `await using`, except one that was loaded as ES modules
 * before: call it before the extension's `svelte/compiler` is imported. Another call changes nothing, whichever copy of
 * this module it is of, as does a Svelte that accepts them itself.
 *
 * @example
 *   acceptLatestSyntax();
 *   const vite = await importOwnVite(root);
 */
export function acceptLatestSyntax({
  wrapping = compile => compile
}: {
  /** What a caller puts around Svelte's compiling functions besides. */
  wrapping?: (compile: Compile) => Compile;
} = {}) {
  const isAccepting = Symbol.for(CHECKED) in globalThis;
  if (isAccepting) {
    return;
  }

  Object.assign(globalThis, {
    [Symbol.for(CHECKED)]: (compile: Compile) => wrapping(checkedCompiler(compile))
  });
  registerHooks({
    load(...[url, context, nextLoad]) {
      const loaded = nextLoad(url, context);
      const source = changed(url);
      return source === undefined
        ? loaded
        : {
            ...loaded,
            source
          };
    }
  });
  renewLoaded();
}

/**
 * A plugin for the pages' Vite config, by which `svelte-check` and the editor's Svelte language server take the
 * JavaScript in components that `dev` and `build` take: `using` and `await using`, with the same error for one at the
 * top level of a component.
 *
 * @example
 *   export default defineConfig({ plugins: [svelte(), latestSyntax()] });
 */
export function latestSyntax() {
  acceptLatestSyntax();
  return {
    // Its start says that it is none for `dev` to run on the pages
    name: "vite-plugin-svelte-latest-syntax"
  };
}
