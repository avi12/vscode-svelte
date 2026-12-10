// The runtime is installed as `CommonJS`, where `require`, `__filename` and `__dirname` exist. Tests run its sources as
// the ES modules Node strips them to, so this preload gives each of them those three
import { registerHooks } from "node:module";

import * as zod from "zod/mini";

import { provideZod } from "#runtime/shared/zod/instance.ts";

const RUNTIME_URL = new URL("../../runtime/", import.meta.url).href;
const GLOBALS =
  'const require = process.getBuiltinModule("node:module").createRequire(import.meta.url); ' +
  "const __filename = import.meta.filename; const __dirname = import.meta.dirname; ";

provideZod(zod);
registerHooks({
  load(url, context, nextLoad) {
    const loaded = nextLoad(url, context);
    const isRuntimeSource = url.startsWith(RUNTIME_URL) && url.endsWith(".ts") && !url.endsWith(".test.ts");
    return isRuntimeSource
      ? {
          ...loaded,
          source: GLOBALS + String(loaded.source)
        }
      : loaded;
  }
});
