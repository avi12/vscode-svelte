// @ts-check
// A swap evaluates an edited rune module anew, which would start its `$state` over. In the compiled module, each state
// made while the module is evaluated takes the value its predecessor has now, unless its initial value was edited.
// Plain JavaScript, as the compiler's process loads it from under `node_modules`
import { createRequire } from "node:module";
import path from "node:path";

/** The runtime's functions that make state, and those that name what they make. */
const MAKERS = new Set(["state", "proxy"]);
const TAGS = new Set(["tag", "tag_proxy"]);
const RUNE_MODULE = /\.svelte\.[jt]s$/u;
/** Put into the module on one line, so the source map keeps its lines. */
const KEEPER = [
  "(id => {",
  'const all = (globalThis[Symbol.for("vscode-svelte.runes")] ??= new Map());',
  "const before = all.get(id), now = new Map(), counts = new Map();",
  "let isDone = false;",
  "return {",
  "rune(label, text, init, make, read) {",
  "if (isDone) return make(init());",
  "const count = counts.get(label) ?? 0; counts.set(label, count + 1);",
  "const key = `${label}#${count}`, old = before?.get(key);",
  "const made = make(old && old.text === text ? old.value() : init());",
  "now.set(key, { text, value: read ? () => read(made) : () => made });",
  "return made;",
  "},",
  "done() { isDone = true; all.set(id, now); }",
  "};",
  "})"
].join(" ");

/** @param {string} id */
function isRuneModule(id) {
  return RUNE_MODULE.test(id.split("?")[0] ?? id);
}

/** @param {any} node @returns {string | undefined} The runtime's function a call is of. */
function runtimeCallee(node) {
  const isCall = node.type === "CallExpression" && node.callee.type === "MemberExpression";
  return isCall && node.callee.object.name === "$" ? node.callee.property.name : undefined;
}

/**
 * @param {any} tree
 * @returns {{ call: any, label: string }[]} The outermost calls that make state.
 */
function stateCalls(tree) {
  /** @type {{ call: any, label: string }[]} */
  const calls = [];

  /** @param {{ node: any, label: string }} parts */
  function visit({ node, label }) {
    const isNode = typeof node?.type === "string";
    if (!isNode) {
      return;
    }

    const name = runtimeCallee(node);
    if (name !== undefined && MAKERS.has(name)) {
      calls.push({
        call: node,
        label
      });
      return;
    }

    const named = name !== undefined && TAGS.has(name) ? String(node.arguments[1]?.value) : label;
    for (const child of Object.values(node).flat()) {
      visit({
        node: child,
        label: named
      });
    }
  }

  visit({
    node: tree,
    label: ""
  });
  return calls;
}

/**
 * Rewrites compiled rune modules with the parser Svelte itself uses.
 * @param {string} root The folder Svelte resolves from.
 */
export function createRuneKeeper(root) {
  const own = createRequire(path.join(root, "package.json"));
  const { parse } = createRequire(own.resolve("svelte/compiler"))("acorn");

  /** @param {{ code: string, id: string }} module */
  return function keepRunes({ code, id }) {
    const tree = parse(code, {
      ecmaVersion: "latest",
      sourceType: "module"
    });
    const calls = stateCalls(tree).filter(({ call }) => {
      const [initial] = call.arguments;
      return initial !== undefined && !/\bawait\b/u.test(code.slice(initial.start, initial.end));
    });
    const lastImport = tree.body.findLast((/** @type {any} */ node) => node.type === "ImportDeclaration");
    if (calls.length === 0 || !lastImport) {
      return code;
    }

    let result = code;
    // From the end, so that the earlier positions stay
    for (const { call, label } of calls.toSorted((first, second) => second.call.start - first.call.start)) {
      const [initial] = call.arguments;
      const text = code.slice(initial.start, initial.end);
      const maker = call.callee.property.name;
      const read = maker === "state" ? ", $.get" : "";
      const replaced = `__runes.rune(${JSON.stringify(label)}, ${JSON.stringify(text)}, () => (${text}), $.${maker}${read})`;
      result = result.slice(0, call.start) + replaced + result.slice(call.end);
    }
    const keeper = ` const __runes = ${KEEPER}(${JSON.stringify(id)});`;
    const mapStart = result.lastIndexOf("\n//# sourceMappingURL=");
    const end = mapStart === -1 ? result.length : mapStart;
    return `${result.slice(0, lastImport.end)}${keeper}${result.slice(lastImport.end, end)}\n__runes.done();${result.slice(end)}`;
  };
}

/** The same for the pages the extension's own Vite serves. @param {string} root */
export function keptRunes(root) {
  const keepRunes = createRuneKeeper(root);
  return {
    name: "vscode-svelte:kept-runes",
    // After Svelte's, so the runes are compiled
    enforce: /** @type {const} */ ("post"),
    /** @param {string} code @param {string} id */
    transform(code, id) {
      const [file = id] = id.split("?");
      return isRuneModule(file)
        ? {
            code: keepRunes({
              code,
              id: file
            }),
            map: null
          }
        : null;
    }
  };
}
