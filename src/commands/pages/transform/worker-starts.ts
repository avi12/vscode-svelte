// The workers a page's module starts, in development: `startWorker(new URL("./x.ts", import.meta.url))`, and the same
// within `new Worker(…)` and `new SharedWorker(…)`. As in a build, each address becomes an import of the bundled
// worker, so its TypeScript and its imports work, and an edit of what it is made of reaches the module that starts it.
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

import { withWorkerUrls, WORKER_URL_NAME } from "#commands/build/pages/worker-urls.ts";
import type { Vite } from "#shared/vite/own-vite.ts";

/** A call given a module's neighbour by its address, which one that starts a worker is. */
const ADDRESSED_CALL = /\(\s*new\s+URL\(\s*(?:"[^"]*"|'[^']*')\s*,\s*import\.meta\.url/u;
/** What the name of every such call ends with, or of what it was imported as. */
const STARTER = "Worker";
/**
 * Asks for the URL of a bundled worker. The server answers any import whose query has a part `url` with the address of
 * the file itself, so here that part has an empty value.
 */
const WORKER_ADDRESS = "?worker&url=";
/** The same import as an author writes it, up to the quote. */
const WRITTEN_ADDRESS = /\?(?<kind>(?:shared)?worker)&url(?=["'`])/gu;
/** A bundled worker's URL is a `blob:` one of the page already, which it may start from. */
const OWN_URL = `function ${WORKER_URL_NAME}(url) { return url; }`;

/** Whether a module has the look of one that starts a worker, before it is read in full. */
export function mayStartWorker(source: string) {
  return (source.includes(STARTER) && ADDRESSED_CALL.test(source)) || source.search(WRITTEN_ADDRESS) !== -1;
}

/** The specifier of a worker's source, which as in any `new URL` is beside the module unless it is an alias. */
function specifierOf({ source, file }: { source: string; file: string }) {
  const isNeighbour = !source.startsWith(".") && existsSync(path.join(path.dirname(file), source));
  return isNeighbour ? `./${source}` : source;
}

/** The compiled JavaScript of the page's module `file`, with the workers it starts bundled. */
export function withBundledWorkers({ code, file }: { code: string; file: string }) {
  const addressed = code.replaceAll(WRITTEN_ADDRESS, "?$<kind>&url=");
  if (!mayStartWorker(addressed)) {
    return addressed;
  }

  const vite: Vite = createRequire(import.meta.url)("vite");
  const { code: started, names } = withWorkerUrls({
    vite,
    code: addressed,
    program: vite.parseAst(addressed)
  });
  if (names.size === 0) {
    return addressed;
  }

  const imports = [...names].map(([source, name]) => {
    const specifier = specifierOf({
      source,
      file
    });
    return `import ${name} from ${JSON.stringify(specifier + WORKER_ADDRESS)};`;
  });
  // At the end, so no line moves
  return [started, OWN_URL, ...imports, ""].join("\n");
}
