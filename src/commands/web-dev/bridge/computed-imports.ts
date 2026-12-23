// Finds the file an `import()` names whose specifier is computed as the module runs, such as `./words/${language}.json`.
// The server writes the ids of the others; a build makes a list of the files such a template can name
import { realpathSync } from "node:fs";

import type * as runner from "#runtime/native/options.ts";
import type { ComputedImport } from "#runtime/web/protocol.ts";
import type { Vite } from "#shared/vite/own-vite.ts";

/** A build lists project files alone, so a package named by a computed specifier is refused here too. */
const PACKAGES_FOLDER = "/node_modules/";
/** A project file's id: absolute, with `/`, as the server has it. */
const FILE_ID = /^(?:[A-Za-z]:)?\//u;

/** Resolves computed specifiers as a build does: from the importing module, through the aliases and tsconfig `paths`. */
export function createComputedImports({ vite, options }: { vite: Vite; options: () => runner.LoaderOptions }) {
  /** The id of the project module, if there is one. */
  return async ({ specifier, importer }: ComputedImport) => {
    const { root, aliases = [], rootAlias } = options();
    const folder = realpathSync.native(root);
    // Made for each request, since a resolver remembers which files it did not find
    const config = await vite.resolveConfig(
      {
        root: folder,
        configFile: false,
        logLevel: "silent",
        resolve: {
          tsconfigPaths: true,
          alias: {
            ...Object.fromEntries(aliases),
            ...(rootAlias && {
              "@": folder
            })
          }
        }
      },
      "serve"
    );
    const id = await config.createResolver({ tsconfigPaths: true })(specifier, importer);
    const isProjectFile = id !== undefined && FILE_ID.test(id) && !id.includes(PACKAGES_FOLDER);
    return isProjectFile ? id : undefined;
  };
}
