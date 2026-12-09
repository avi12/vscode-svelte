// @ts-check
// Preloaded into the pages server's Node processes. In the one that compiles for `vscode-web`, which that server names
// by its settings variable, rune modules come out keeping their state
import { createRequire } from "node:module";
import path from "node:path";

import { createRuneKeeper } from "./keep-runes.mjs";

const [, root] = process.argv;
if (process.env.WEB_HOT_SETTINGS !== undefined && root !== undefined) {
  try {
    const compiler = createRequire(path.join(root, "package.json"))("svelte/compiler");
    const keepRunes = createRuneKeeper(root);
    const { compileModule } = compiler;
    compiler.compileModule = (/** @type {string} */ source, /** @type {{ filename: string }} */ options) => {
      const compiled = compileModule(source, options);
      compiled.js.code = keepRunes({
        code: compiled.js.code,
        id: options.filename
      });
      return compiled;
    };
  } catch (error) {
    // On standard error, as standard output is the compiler's protocol
    console.error(`Rune modules start their state over on each swap: ${error}`);
  }
}
