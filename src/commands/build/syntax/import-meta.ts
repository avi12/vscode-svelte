// `import.meta` in a bundle. A bundle is one file in another folder than its sources, and CommonJS has no `import.meta`
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import type { ESTree, Plugin } from "vite";

import { MODULES_FOLDER } from "#commands/build/externals/packages.ts";
import { ModuleFormat } from "#commands/build/format.ts";
import type { Vite } from "#shared/vite/own-vite.ts";
import { projectFile } from "#shared/vite/project-files.ts";

const Meta = {
  URL: "url",
  DIRNAME: "dirname",
  FILENAME: "filename",
  RESOLVE: "resolve"
} as const;

/** What `import.meta` has of files, which only Node gives it. */
const FILE_PROPERTIES: ReadonlySet<string> = new Set([Meta.DIRNAME, Meta.FILENAME, Meta.RESOLVE]);

/** A module without it has none of this to rewrite. */
const HAS_IMPORT_META = {
  code: /\bimport\.meta\b/u
};
/** An address that is no file beside the module: a full URL, a path of the server, or one with a query or a hash. */
const NO_RELATIVE_FILE = /^(?:[a-z][a-z\d+.-]*:|\/)|[?#]/iu;

const RESOLVER_ID = "virtual:vscode-svelte/import-meta-resolve";
const RESOLVER_NAME = "__vscodeSvelteResolverFrom";
/** `import.meta.resolve` for CommonJS, over `require.resolve`. */
const RESOLVER_SOURCE = `
import { createRequire, isBuiltin } from "node:module";
import { pathToFileURL } from "node:url";

export function resolverFrom(base) {
  const { resolve } = createRequire(base);
  return specifier => {
    if (isBuiltin(specifier)) {
      return specifier.startsWith("node:") ? specifier : "node:" + specifier;
    }

    const isRelative = /^\\.{0,2}\\//u.test(specifier);
    return isRelative || URL.canParse(specifier)
      ? new URL(specifier, base).href
      : pathToFileURL(resolve(specifier)).href;
  };
}
`;

const ASSETS_FOLDER = "assets";
const HASH_LENGTH = 8;

/** A use of `import.meta` in a module. */
interface Use {
  /** The property that is read. */
  property: string;
  /** The `import.meta.<property>` itself. */
  node: ESTree.MemberExpression;
}

/** The `import.meta.<property>` that `node` is, if it is one. */
function useOf(node: ESTree.Node | undefined) {
  const isMeta =
    node?.type === "MemberExpression" &&
    node.object.type === "MetaProperty" &&
    node.object.meta.name === "import" &&
    node.property.type === "Identifier" &&
    !node.computed;
  return isMeta && node.property.type === "Identifier"
    ? ({
        property: node.property.name,
        node
      } satisfies Use)
    : undefined;
}

/** What {@link metaIn} reads. */
interface ParsedModule {
  vite: Vite;
  program: ESTree.Program;
}

/**
 * Every `import.meta.<property>` of a module, and the literals of its `new URL("<file>", import.meta.url)` and
 * `import.meta.resolve("./<file>")`.
 */
function metaIn({ vite, program }: ParsedModule) {
  const uses: Use[] = [];
  const addresses: ESTree.StringLiteral[] = [];
  function visitMember(node: ESTree.MemberExpression) {
    const use = useOf(node);
    if (use !== undefined) {
      uses.push(use);
    }
  }

  function visitNew({ callee, arguments: [source, base] }: ESTree.NewExpression) {
    const isUrl = callee.type === "Identifier" && callee.name === "URL" && useOf(base)?.property === Meta.URL;
    const isAddress =
      isUrl && source?.type === "Literal" && typeof source.value === "string" && !NO_RELATIVE_FILE.test(source.value);
    if (isAddress) {
      addresses.push(source);
    }
  }

  function visitCall({ callee, arguments: [source] }: ESTree.CallExpression) {
    const isResolve = useOf(callee)?.property === Meta.RESOLVE;
    const isAddress =
      isResolve &&
      source?.type === "Literal" &&
      typeof source.value === "string" &&
      source.value.startsWith(".") &&
      !NO_RELATIVE_FILE.test(source.value);
    if (isAddress) {
      addresses.push(source);
    }
  }

  new vite.Visitor({
    MemberExpression: visitMember,
    NewExpression: visitNew,
    CallExpression: visitCall
  }).visit(program);
  return {
    uses,
    addresses
  };
}

/** Answers the module that stands for `import.meta.resolve`. */
const resolver = {
  resolveId: (id: string) => (id === RESOLVER_ID ? `\0${RESOLVER_ID}` : undefined),
  load: (id: string) => (id === `\0${RESOLVER_ID}` ? RESOLVER_SOURCE : undefined)
};
const RESOLVER_IMPORT = `import { resolverFrom as ${RESOLVER_NAME} } from ${JSON.stringify(RESOLVER_ID)};\n`;

/** The file a module is, without the query that asks for another form of it; none for one that a plugin made up. */
function fileOf(id: string) {
  const [file = ""] = id.split("?");
  return path.isAbsolute(file) ? path.normalize(file) : undefined;
}

/** A name for a file among the bundle's own: the same in every build, so the next one overwrites it. */
function assetName({ root, file }: { root: string; file: string }) {
  const from = projectFile({
    root,
    id: file
  });
  const hash = createHash("sha256").update(from).digest("hex").slice(0, HASH_LENGTH);
  const { name, ext } = path.parse(file);
  return `${ASSETS_FOLDER}/${name}-${hash}${ext}`;
}

/** What {@link importMetaInNode} works on. */
interface NodeBundle {
  vite: Vite;
  /** The extension folder. */
  root: string;
  /** The bundle's format. */
  format: ModuleFormat;
}

/**
 * For a bundle that Node loads: a file that a module names by `new URL("./file", import.meta.url)` goes beside the
 * bundle, as `import.meta.url` is the bundle's own there, and CommonJS gets `import.meta.resolve`.
 */
export function importMetaInNode({ vite, root, format }: NodeBundle) {
  /** The files that modules name, by the name each has beside the bundle. */
  const named = new Map<string, string>();
  return {
    name: "vscode-svelte:import-meta-in-node",
    ...resolver,
    transform: {
      order: "post",
      filter: HAS_IMPORT_META,
      handler(_code, id, { ast, magicString }) {
        const own = fileOf(id);
        if (own === undefined || ast === undefined || magicString === undefined) {
          return undefined;
        }

        const { uses, addresses } = metaIn({
          vite,
          program: ast
        });
        for (const { start, end, value } of addresses) {
          const file = fileURLToPath(new URL(value, pathToFileURL(own)));
          const isFile = statSync(file, { throwIfNoEntry: false })?.isFile() === true;
          if (isFile) {
            const fileName = assetName({
              root,
              file
            });
            this.addWatchFile(file);
            named.set(fileName, file);
            magicString.overwrite(start, end, JSON.stringify(`./${encodeURI(fileName)}`));
          }
        }

        const resolves = uses.filter(({ property }) => property === Meta.RESOLVE);
        const isMissing = format === ModuleFormat.CJS && resolves.length > 0;
        if (isMissing) {
          for (const { node } of resolves) {
            magicString.overwrite(node.start, node.end, `${RESOLVER_NAME}(import.meta.url)`);
          }
          magicString.prepend(RESOLVER_IMPORT);
        }

        return magicString.hasChanged() ? { code: magicString } : undefined;
      }
    },
    // Vite drops what a module emitted earlier from a server build, which has the client's assets
    generateBundle() {
      for (const [fileName, file] of named) {
        this.emitFile({
          type: "asset",
          fileName,
          source: readFileSync(file)
        });
      }
    }
  } satisfies Plugin;
}

/** What {@link importMetaInScript} works on. */
interface ScriptBundle {
  vite: Vite;
  /** The extension folder, which a module is named from. */
  root: string;
  /** What the script takes for its own URL: the source of a string or of a member expression. */
  url: string;
}

/**
 * For a bundle that no Node loads, a CommonJS or a plain script, where a file system has no meaning: `import.meta.url`
 * is a valid URL, and reading a path stops the build. A dependency finds that property `undefined`, for one that runs
 * in a browser asks before it uses it.
 */
export function importMetaInScript({ vite, root, url }: ScriptBundle) {
  return {
    name: "vscode-svelte:import-meta-in-script",
    config: () => ({
      define: {
        "import.meta.url": url,
        // Said here, or the bundler warns of each dependency that asks
        ...Object.fromEntries([...FILE_PROPERTIES].map(property => [`import.meta.${property}`, "undefined"]))
      }
    }),
    transform: {
      order: "post",
      filter: HAS_IMPORT_META,
      handler(_code, id, { ast }) {
        const file = fileOf(id);
        const isOwn = file !== undefined && !file.split(path.sep).includes(MODULES_FOLDER);
        if (ast === undefined || !isOwn) {
          return;
        }

        const { uses } = metaIn({
          vite,
          program: ast
        });
        const used = uses.find(({ property }) => FILE_PROPERTIES.has(property));
        if (used !== undefined) {
          const from = projectFile({
            root,
            id: file
          });
          this.error(
            `${from} reads import.meta.${used.property}, which only Node has: this bundle runs in a browser. Import ` +
              'the file itself, as text with { type: "text" } or by new URL("./file", import.meta.url), or let the ' +
              "extension read it from `context.extensionUri` with `vscode.workspace.fs`"
          );
        }
      }
    }
  } satisfies Plugin;
}

/** For a bundle that is evaluated in place of its sources: each module's `import.meta` is that of its own file. */
export function importMetaOfSources(vite: Vite) {
  return {
    name: "vscode-svelte:import-meta-of-sources",
    ...resolver,
    transform: {
      order: "post",
      filter: HAS_IMPORT_META,
      handler(_code, id, { ast, magicString }) {
        const file = fileOf(id);
        if (file === undefined || ast === undefined || magicString === undefined) {
          return undefined;
        }

        const url = JSON.stringify(pathToFileURL(file).href);
        const values: ReadonlyMap<string, string> = new Map([
          [Meta.URL, url],
          [Meta.DIRNAME, JSON.stringify(path.dirname(file))],
          [Meta.FILENAME, JSON.stringify(file)],
          [Meta.RESOLVE, `${RESOLVER_NAME}(${url})`]
        ]);
        const { uses } = metaIn({
          vite,
          program: ast
        });
        for (const { property, node } of uses) {
          const value = values.get(property);
          if (value !== undefined) {
            magicString.overwrite(node.start, node.end, value);
          }
        }

        const isResolving = uses.some(({ property }) => property === Meta.RESOLVE);
        if (isResolving) {
          magicString.prepend(RESOLVER_IMPORT);
        }

        return { code: magicString };
      }
    }
  } satisfies Plugin;
}
