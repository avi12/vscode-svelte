// What a build says about names the framework renamed: the old import specifiers, defines and option keys that
// `migrations.json` lists, found in the extension's sources, with the codemod that moves them
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import * as z from "zod";

import { CONFIG_FILE } from "#shared/config.ts";
import { ENTRYPOINTS_FOLDER } from "#shared/protocol.ts";

const SOURCE = /\.(?:ts|tsx|svelte)$/u;
const MIGRATIONS_FILE = new URL("../../migrations.json", import.meta.url);
const migrationsSchema = z.object({
  moduleRenames: z.record(z.string(), z.string()),
  kinds: z.array(
    z.object({
      oldDefine: z.string().optional(),
      newDefine: z.string().optional()
    })
  ),
  config: z.object({ oldExport: z.string() }),
  cli: z.object({ commands: z.record(z.string(), z.string()) })
});

function sourcesUnder(folder: string) {
  if (!existsSync(folder)) {
    return [];
  }

  return readdirSync(folder, {
    recursive: true,
    encoding: "utf8"
  })
    .filter(name => SOURCE.test(name))
    .map(name => path.join(folder, name));
}

/**
 * One line for each old name of `migrations.json` that the sources of the extension `root` still use, with the command
 * that renames them all.
 *
 * @example
 * migrationWarnings(process.cwd()); // ["entrypoints/hi.ts imports vscode-svelte/entrypoint, now vscode-svelte/entrypoints; ..."]
 */
export function migrationWarnings(root: string) {
  const table = migrationsSchema.parse(JSON.parse(readFileSync(MIGRATIONS_FILE, "utf8")));
  const renamedDefines = table.kinds.filter(({ oldDefine, newDefine }) => oldDefine !== newDefine);
  const files = [...sourcesUnder(path.join(root, ENTRYPOINTS_FOLDER)), path.join(root, CONFIG_FILE)].filter(file =>
    existsSync(file)
  );
  const notes = files.flatMap(file => {
    const text = readFileSync(file, "utf8");
    const modules = Object.entries(table.moduleRenames).filter(([from]) => text.includes(`"${from}"`));
    const defines = renamedDefines.filter(({ oldDefine }) => oldDefine !== undefined && text.includes(oldDefine));
    const hasOldExport =
      path.basename(file) === CONFIG_FILE && text.includes(`export const ${table.config.oldExport} `);
    return [
      ...modules.map(([from, to]) => `${from} is now ${to}`),
      ...defines.map(({ oldDefine, newDefine }) => `${oldDefine} is now ${newDefine}`),
      ...(hasOldExport ? [`${CONFIG_FILE} exports its config by default`] : [])
    ].map(note => `${path.relative(root, file)}: ${note}`);
  });
  return notes.length === 0
    ? []
    : [
        ...notes,
        "Rename them all with: bun <intellij-svelte>/tooling/svelte-fw-migrate/src/main.ts . --framework vs --write"
      ];
}

/**
 * The verb that took the place of a command-line verb of an earlier version, or `undefined` for one that was not renamed.
 *
 * @example
 * renamedVerb("publish"); // "submit"
 */
export function renamedVerb(verb: string) {
  const { cli } = migrationsSchema.parse(JSON.parse(readFileSync(MIGRATIONS_FILE, "utf8")));
  return Object.hasOwn(cli.commands, verb) ? cli.commands[verb] : undefined;
}
