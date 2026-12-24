// Preloaded into the pages server's Node processes, and by Node into each of their threads. In the one that compiles for
// `vscode-web`, which that server names by its settings variable, Svelte takes `using`, the workers that its files start
// are bundled, and rune modules come out keeping their state. Its main thread compiles those modules, its settings'
// thread the components
import { createRequire } from "node:module";
import path from "node:path";
import { isMainThread } from "node:worker_threads";

import type * as svelteCompiler from "svelte/compiler";

import { withBundledWorkers } from "#commands/pages/transform/worker-starts.ts";
import { acceptLatestSyntax } from "#shared/vite/svelte-syntax.ts";
import type { Compile } from "#shared/vite/svelte-syntax.ts";

import { createRuneKeeper } from "./keep-runes.ts";

/** The variable `vscode-web` starts its compiler's process with. */
const COMPILER_VARIABLE = "WEB_HOT_SETTINGS";

/** One of Svelte's compiling functions as the pages' server needs it. */
function compilerForPages(compile: Compile) {
  return (...[source, options]: Parameters<Compile>) => {
    const compiled = compile(source, options);
    compiled.js.code = withBundledWorkers({
      code: compiled.js.code,
      file: options.filename ?? ""
    });
    return compiled;
  };
}

function keepRuneModules(root: string) {
  const compiler: typeof svelteCompiler = createRequire(path.join(root, "package.json"))("svelte/compiler");
  const keepRunes = createRuneKeeper(root);
  const { compileModule } = compiler;
  compiler.compileModule = (source, options) => {
    const compiled = compileModule(source, options);
    compiled.js.code = keepRunes({
      code: compiled.js.code,
      id: options.filename ?? ""
    });
    return compiled;
  };
}

function startCompiler() {
  acceptLatestSyntax({ wrapping: compilerForPages });
  const [, root] = process.argv;
  const isRuneCompiler = isMainThread && root !== undefined;
  if (!isRuneCompiler) {
    return;
  }

  try {
    keepRuneModules(root);
  } catch (error) {
    // On standard error, as standard output is the compiler's protocol
    console.error(`Rune modules start their state over on each swap: ${error}`);
  }
}

if (process.env[COMPILER_VARIABLE] !== undefined) {
  startCompiler();
}
