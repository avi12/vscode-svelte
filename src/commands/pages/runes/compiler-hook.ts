// Preloaded into the pages server's Node processes. In the one that compiles for `vscode-web`, which that server names
// by its settings variable, rune modules come out keeping their state
import { createRequire } from "node:module";
import path from "node:path";

import type * as svelteCompiler from "svelte/compiler";

import { createRuneKeeper } from "./keep-runes.ts";

/** The variable `vscode-web` starts its compiler's process with. */
const COMPILER_VARIABLE = "WEB_HOT_SETTINGS";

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

const [, root] = process.argv;
if (process.env[COMPILER_VARIABLE] !== undefined && root !== undefined) {
  try {
    keepRuneModules(root);
  } catch (error) {
    // On standard error, as standard output is the compiler's protocol
    console.error(`Rune modules start their state over on each swap: ${error}`);
  }
}
