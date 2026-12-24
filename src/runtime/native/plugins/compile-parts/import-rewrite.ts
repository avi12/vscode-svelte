// Rewrites the imports of a compiled module that the plugins answer: to the file each leads to, or to a stub

import { readFile } from "node:fs/promises";
import { isBuiltin } from "node:module";

import type * as esModuleLexerTypes from "es-module-lexer";
import type { DevEnvironment } from "vite";

import { VSCODE_SPECIFIER } from "#runtime/native/options.ts";

import { isFile, writeStub } from "./file-io.ts";
import { applyEdits, editOf } from "./import-edits.ts";
import { slashed, splitQuery } from "./module-ids.ts";

/** The import queries the server answers itself. */
const SERVER_QUERIES = new Set(["raw", "url"]);
/** What the id of a module that is no file starts with. */
const VIRTUAL = "\0";

/** What rewrites a module's imports, with the container that runs the plugins and the one that runs without. */
export function createImportRewriter({
  lexer,
  container,
  plain,
  stubFolder
}: {
  lexer: typeof esModuleLexerTypes;
  container: DevEnvironment["pluginContainer"];
  plain: DevEnvironment["pluginContainer"];
  stubFolder: string;
}) {
  function stubOf(id: string) {
    return writeStub({
      stubFolder,
      id
    });
  }

  /** What an import is rewritten to, or nothing where the server reads it as written. */
  async function targetOf({
    specifier,
    importer,
    isStubbed
  }: {
    specifier: string;
    importer: string;
    isStubbed: boolean;
  }) {
    const isNoFile = specifier === VSCODE_SPECIFIER || isBuiltin(specifier) || specifier.startsWith("data:");
    if (isNoFile) {
      return undefined;
    }

    const found = await container.resolveId(specifier, importer);
    if (!found || found.external) {
      return undefined;
    }

    const [, query = ""] = splitQuery(specifier);
    if (SERVER_QUERIES.has(query)) {
      // The server answers these itself, unless a plugin has something to say of one
      return (await isAnswered(found.id)) ? stubOf(found.id) : undefined;
    }

    // From a stub's folder nothing resolves, so each of its imports names its file. What Vite itself makes up, such as
    // the helpers of compiled syntax, the server does not have
    const isOurs =
      isStubbed || found.id.startsWith(VIRTUAL) || (await plain.resolveId(specifier, importer))?.id !== found.id;
    if (!isOurs) {
      return undefined;
    }

    // The server keeps the query of a file's import, and asks for it by both
    const [file = "", asked = ""] = splitQuery(found.id);
    const isOwnFile = asked === "" && isFile(file);
    return isOwnFile ? slashed(file) : stubOf(found.id);
  }

  /** The ESM of a `?raw` import, before the plugins transform it. */
  async function rawModule(file: string) {
    return `export default ${JSON.stringify(await readFile(file, "utf8"))};`;
  }

  /** Whether the plugins load a `?raw` or `?url` id, or transform what it would be. */
  async function isAnswered(id: string) {
    if (await container.load(id)) {
      return true;
    }

    const [file = "", query = ""] = splitQuery(id);
    const isRawFile = query === "raw" && isFile(file);
    if (!isRawFile) {
      return false;
    }

    const written = await rawModule(file);
    return (await container.transform(written, id)).code !== written;
  }

  async function rewriteImports({ code, importer, isStubbed }: { code: string; importer: string; isStubbed: boolean }) {
    const edits = await Promise.all(
      lexer.parse(code)[0].map(async found => {
        if (found.type === "import-meta" || !found.specifier) {
          return undefined;
        }

        const target = await targetOf({
          specifier: found.specifier,
          importer,
          isStubbed
        });
        if (target === undefined) {
          return undefined;
        }

        return editOf({
          start: found.start,
          end: found.end,
          isDynamic: found.type === "dynamic",
          target
        });
      })
    );
    return applyEdits({
      code,
      edits
    });
  }

  return {
    rawModule,
    rewriteImports
  };
}
