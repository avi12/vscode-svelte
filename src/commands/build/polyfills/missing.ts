// Which files of a finished bundle use what the engine lacks and nothing brings, for the warnings of a build

import { createRequire } from "node:module";

import type { ESTree, Rolldown } from "vite";

import { importedGlobalsIn, namesIn, polyfillsFor, unavailableIn } from "#es/catalog.ts";
import type { Realm } from "#es/catalog.ts";
import { isPolyfillCode } from "#es/polyfills.ts";
import type { Vite } from "#shared/vite/own-vite.ts";
import { projectFile } from "#shared/vite/project-files.ts";

/** A text that may name a member: `Intl["DurationFormat"]`. */
const MEMBER_NAME = /^[\w$]+$/u;

/** What {@link lackedIn} goes by. */
interface Engine {
  /** As a Chrome version. */
  engine: number;
  realm: Realm;
  isNode: boolean;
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

/** The code without the texts it holds, such as a table of API names, but for one that may name a member. */
function withoutTexts(code: string) {
  // Loaded late, as few bundles come this far
  const vite: Vite = createRequire(import.meta.url)("vite");
  const { program, errors } = vite.parseSync("module.js", code);
  if (errors.length > 0) {
    return code;
  }

  const texts: Pick<ESTree.Node, "start" | "end">[] = [];
  function visitLiteral(node: ESTree.Node) {
    const isText = node.type === "Literal" && typeof node.value === "string" && !MEMBER_NAME.test(node.value);
    if (isText) {
      texts.push(node);
    }
  }

  function visitTemplate(node: ESTree.TemplateElement) {
    if (!MEMBER_NAME.test(node.value.raw)) {
      texts.push(node);
    }
  }

  new vite.Visitor({
    Literal: visitLiteral,
    TemplateElement: visitTemplate
  }).visit(program);
  let end = 0;
  const kept = texts
    .toSorted((one, other) => one.start - other.start)
    .map(text => {
      const before = code.slice(end, text.start);
      ({ end } = text);
      return before;
    });
  return [...kept, code.slice(end)].join(" ");
}

/** The modules that the chunks are made of, by the file from the extension folder. Polyfills ask before they use. */
function modulesOf({ root, chunks }: Pick<Finished, "chunks" | "root">) {
  return chunks
    .flatMap(({ modules }) => Object.entries(modules))
    .filter(([id]) => !id.startsWith("\0") && !isPolyfillCode(id))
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
    const { unavailable: named, refused } = lackedIn({
      code,
      ...engine
    });
    const unavailable =
      named.length === 0
        ? []
        : unavailableIn({
            code: withoutTexts(code),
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
