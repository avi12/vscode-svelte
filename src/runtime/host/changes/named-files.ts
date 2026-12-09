// Which running modules name a file of the extension's folder in their source, by which what reads it runs again

import { readFileSync } from "node:fs";
import path from "node:path";

interface NamingModule {
  /** Its id in the runner's graph */
  id: string;
  /** The file it was read from */
  file: string;
  /** What it runs, where there is no file system to read its source from */
  code?: string;
}

/** What `module` is made of; nothing for a module of no source. */
function sourceOf({ file, code }: NamingModule) {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return code ?? "";
  }
}

function idsWhere({ modules, isNaming }: { modules: Iterable<NamingModule>; isNaming: (source: string) => boolean }) {
  return [...modules].filter(module => isNaming(sourceOf(module))).map(({ id }) => id);
}

/** The ids of the modules that name one of `files` by its base name. */
export function modulesNaming({ modules, files }: { modules: Iterable<NamingModule>; files: string[] }) {
  const names = files.map(file => path.basename(file));
  return idsWhere({
    modules,
    isNaming: source => names.some(name => source.includes(name))
  });
}

/**
 * The ids of the modules that name one of `files`; of those nothing names, the ones that name its folder as a string or
 * a part of a path, as one that puts the name together does.
 * @param parts - Paths from the extension folder, with `/`
 */
export function modulesReading({ modules, files }: { modules: Iterable<NamingModule>; files: string[] }) {
  const known = [...modules];
  const found = files.flatMap(file => {
    const named = modulesNaming({
      modules: known,
      files: [file]
    });
    const folder = path.posix.basename(path.posix.dirname(file));
    const isSettled = named.length > 0 || folder === ".";
    if (isSettled) {
      return named;
    }

    const quoted = new RegExp(`["'\`/]${folder.replaceAll(/[$()*+.?[\\\]^{|}]/gu, String.raw`\$&`)}["'\`/]`, "u");
    return idsWhere({
      modules: known,
      isNaming: source => quoted.test(source)
    });
  });
  return [...new Set(found)];
}
