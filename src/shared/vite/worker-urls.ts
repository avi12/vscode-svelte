// Finds the workers a module starts by `new URL("./x.ts", import.meta.url)`, and has each start from the `blob:` URL of
// the script its worker is bundled into
import type { ESTree } from "vite";

import type { Vite } from "#shared/vite/own-vite.ts";

/** An address that names no source file as it is: a full URL, a public file, or one asked something of. */
const NO_SOURCE = /^(?:[a-z][a-z\d+.-]*:|\/|.*[?#])/iu;
const STARTER = "startWorker";
const SHARED_WORKER = "SharedWorker";
const CONSTRUCTORS = ["Worker", SHARED_WORKER];
/** The options of a shared worker, which may be its name alone. */
const SHARED_OPTIONS = '(options => (typeof options === "string" ? { name: options } : options))';
/** Starts the names this adds to a module, which its author would not take. */
const PREFIX = "__vscodeSvelteWorker";
/**
 * The name that a worker's script has the address of its files by, since a `blob:` URL has no folder for a relative one
 * to start from. As long as `import.meta.url`, which a build puts it in place of.
 */
export const WORKER_BASE_NAME = "__workerBaseUrl";

/** The code of a worker's URL: of that address and of the script, each as an expression. */
export function workerUrlCode({ base, script }: { base: string; script: string }) {
  // On the first line of the script, so its source map holds
  const parts = `[\`const ${WORKER_BASE_NAME} = \${JSON.stringify(${base})}; \`, ${script}]`;
  return `/* @__PURE__ */ URL.createObjectURL(/* @__PURE__ */ new Blob(${parts}, { type: "text/javascript" }))`;
}

/** A replacement of `code.slice(start, end)`. */
interface Edit {
  start: number;
  end: number;
  text: string;
}

/** Whether `node` is `import.meta.url`. */
function isModuleUrl(node: ESTree.Argument | undefined) {
  return (
    node?.type === "MemberExpression" &&
    node.object.type === "MetaProperty" &&
    node.property.type === "Identifier" &&
    node.property.name === "url"
  );
}

/** The literal of `new URL("<literal>", import.meta.url)`, if that is what `node` is and it names a source file. */
export function sourceIn(node: ESTree.Argument | undefined) {
  const isUrl = node?.type === "NewExpression" && node.callee.type === "Identifier" && node.callee.name === "URL";
  if (!isUrl) {
    return undefined;
  }

  const [address, base] = node.arguments;
  const isLiteral = address?.type === "Literal" && typeof address.value === "string";
  if (!isLiteral) {
    return undefined;
  }

  const isSource = isModuleUrl(base) && !NO_SOURCE.test(address.value);
  return isSource ? address.value : undefined;
}

/** The names under which a module imports `startWorker`. */
function startersOf({ body }: ESTree.Program) {
  return body
    .filter(statement => statement.type === "ImportDeclaration")
    .flatMap(({ specifiers }) => specifiers)
    .filter(
      specifier =>
        specifier.type === "ImportSpecifier" &&
        specifier.imported.type === "Identifier" &&
        specifier.imported.name === STARTER
    )
    .map(({ local }) => local.name);
}

function applied({ code, edits }: { code: string; edits: readonly Edit[] }) {
  return edits
    .toSorted((first, second) => second.start - first.start)
    .reduce((text, { start, end, text: replacement }) => text.slice(0, start) + replacement + text.slice(end), code);
}

/** What {@link withWorkerUrls} works on. */
interface StartingModule {
  vite: Vite;
  code: string;
  program: ESTree.Program;
}

/**
 * The code with each such URL replaced by a name, which the caller imports the `blob:` URL of the bundled worker under,
 * and those names by the address of the worker. A constructor gets the type `module`, as `startWorker` gives itself.
 */
export function withWorkerUrls({ vite, code, program }: StartingModule) {
  const starters = startersOf(program);
  const edits: Edit[] = [];
  const names = new Map<string, string>();
  function nameOf(source: string) {
    const name = names.get(source) ?? `${PREFIX}${names.size}`;
    names.set(source, name);
    return name;
  }

  function visitCall({ callee, arguments: [url] }: ESTree.CallExpression) {
    const isStarter = callee.type === "Identifier" && starters.includes(callee.name);
    const source = isStarter ? sourceIn(url) : undefined;
    if (url && source !== undefined) {
      edits.push({
        start: url.start,
        end: url.end,
        text: nameOf(source)
      });
    }
  }

  function visitNew({ callee, arguments: [url, options] }: ESTree.NewExpression) {
    const isWorker = callee.type === "Identifier" && CONSTRUCTORS.includes(callee.name);
    const source = isWorker ? sourceIn(url) : undefined;
    const isRewritten = isWorker && source !== undefined && options?.type !== "SpreadElement";
    if (!url || !isRewritten) {
      return;
    }

    edits.push({
      start: url.start,
      end: url.end,
      text: nameOf(source) + (options ? "" : ', { type: "module" }')
    });

    if (options) {
      edits.push(
        {
          start: options.start,
          end: options.start,
          text: `{ ...${callee.name === SHARED_WORKER ? SHARED_OPTIONS : ""}(`
        },
        {
          start: options.end,
          end: options.end,
          text: '), type: "module" }'
        }
      );
    }
  }

  new vite.Visitor({
    CallExpression: visitCall,
    NewExpression: visitNew
  }).visit(program);
  return {
    code: applied({
      code,
      edits
    }),
    names
  };
}
