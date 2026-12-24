// Which files of a finished bundle use what the engine lacks and nothing brings, for the warnings of a build

import type { Rolldown } from "vite";

import { importedGlobalsIn, namesIn, polyfillsFor, unavailableIn } from "#es/catalog.ts";
import type { Realm } from "#es/catalog.ts";
import { projectFile } from "#shared/vite/project-files.ts";

/** The packages that the polyfills are made of, which ask for an API before they use it. */
const OWN_PACKAGE = /[\\/]node_modules[\\/](?:temporal-polyfill|@petamoriken[\\/]float16)[\\/]/u;

/** What {@link lackedIn} goes by. */
interface Engine {
  /** As a Chrome version. */
  engine: number;
  realm: Realm;
  /** Whether the project wants no polyfills, so that what has one is missing too. */
  isRefusing: boolean;
}

/** What {@link missingIn} looks through. */
interface Finished extends Engine {
  /** The extension folder. */
  root: string;
  chunks: readonly Rolldown.OutputChunk[];
  /** Whether a polyfill is in the bundle by an import of the project's own. */
  isBrought: (polyfill: { module: string }) => boolean;
}

function lackedIn({ code, isRefusing, ...target }: Engine & { code: string }) {
  const source = {
    code,
    ...target
  };
  return {
    unavailable: unavailableIn(source),
    refused: isRefusing ? [...importedGlobalsIn(source), ...polyfillsFor(source)] : []
  };
}

/** The modules that the chunks are made of, by the file from the extension folder. */
function modulesOf({ root, chunks }: Pick<Finished, "chunks" | "root">) {
  return chunks
    .flatMap(({ modules }) => Object.entries(modules))
    .filter(([id]) => !id.startsWith("\0") && !OWN_PACKAGE.test(id))
    .map(([id, { code }]) => ({
      file: projectFile({
        root,
        id
      }),
      code: code ?? ""
    }));
}

/** Each API that the chunks use and their engine lacks, with the files that use it by themselves. */
export function missingIn({ root, chunks, isBrought, ...engine }: Finished) {
  // Without comments, which the modules may still have
  const finished = chunks.map(({ code }) =>
    lackedIn({
      code,
      ...engine
    })
  );
  const rows = [
    ...new Set(finished.flatMap(({ unavailable }) => unavailable)),
    ...new Set(finished.flatMap(({ refused }) => refused.filter(polyfill => !isBrought(polyfill))))
  ];
  if (rows.length === 0) {
    return [];
  }

  const modules = modulesOf({
    root,
    chunks
  }).map(({ file, code }) => {
    const { unavailable, refused } = lackedIn({
      code,
      ...engine
    });
    return {
      file,
      code,
      lacked: new Set<(typeof rows)[number]>([...unavailable, ...refused])
    };
  });
  return rows.flatMap(row => {
    const users = modules.filter(({ lacked }) => lacked.has(row));
    return users.length === 0
      ? []
      : [
          {
            chrome: row.chrome,
            names: namesIn({
              names: row.names,
              code: users.map(({ code }) => code).join("\n")
            }),
            files: [...new Set(users.map(({ file }) => file))],
            /** Whether there is a polyfill, which the project does not want. */
            isRefused: "module" in row
          }
        ];
  });
}
