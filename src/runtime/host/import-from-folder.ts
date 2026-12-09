// A package as the loader runs it: the copy installed for vscode-svelte, not for the installed extension

import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

/** Imports a package from a folder. */
export function importFromFolder({ specifier, folder }: { specifier: string; folder: string }) {
  const file = createRequire(path.join(folder, "package.json")).resolve(specifier);
  return import(pathToFileURL(file).href);
}
