// A Node host's way to the zod installed for vscode-svelte
import { createRequire } from "node:module";
import path from "node:path";

import { provideZod } from "./instance.ts";

/** Provides the zod installed in `packageFolder`. */
export function loadZod(packageFolder: string) {
  provideZod(createRequire(path.join(packageFolder, "package.json"))("zod/mini"));
}
