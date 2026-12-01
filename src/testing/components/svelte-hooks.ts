// Lets Node import a component as the server renders it: Svelte compiles each `.svelte` file, a stylesheet is empty
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

import { compile } from "svelte/compiler";

/** Registers the hooks; call it before importing a component. */
export function useSvelteComponents() {
  registerHooks({
    load(url, context, nextLoad) {
      if (url.endsWith(".css")) {
        return {
          format: "module",
          source: "",
          shortCircuit: true
        };
      }

      if (!url.endsWith(".svelte")) {
        return nextLoad(url, context);
      }

      const filename = fileURLToPath(url);
      const { js } = compile(readFileSync(filename, "utf8"), {
        filename,
        generate: "server"
      });
      // The compiled module's bare imports resolve from the component's own folder
      return {
        format: "module",
        source: `${js.code}\n//# sourceURL=${pathToFileURL(filename).href}`,
        shortCircuit: true
      };
    }
  });
}
