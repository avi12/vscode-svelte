// A swap evaluates an edited rune module anew, which would start its `$state` over. In the compiled module, each state
// made while the module is evaluated takes the value its predecessor has now, unless its initial value was edited.
import { createRequire } from "node:module";
import path from "node:path";

import * as z from "zod/mini";

/** The runtime's functions that make state, and those that name what they make. */
const MAKERS = new Set(["state", "proxy"]);
const TAGS = new Set(["tag", "tag_proxy"]);
/** The syntax nodes with an `await` and a `yield` of their own. */
const FUNCTION = /Function/u;
/** Put into the module on one line, so the source map keeps its lines. */
const KEEPER = [
  "(id => {",
  'const all = (globalThis[Symbol.for("vscode-svelte.runes")] ??= new Map());',
  "const before = all.get(id), now = new Map(), counts = new Map();",
  "let isDone = false;",
  "const slotOf = (label, text) => {",
  "const count = counts.get(label) ?? 0; counts.set(label, count + 1);",
  "const key = `${label}#${count}`, old = before?.get(key);",
  "return { key, text, old: old?.text === text ? old : undefined };",
  "};",
  "const hold = ({ key, text }, made, read) => {",
  "now.set(key, { text, value: read ? () => read(made) : () => made });",
  "return made;",
  "};",
  "return {",
  "rune(label, text, init, make, read) {",
  "if (isDone) return make(init());",
  "const slot = slotOf(label, text);",
  "return hold(slot, make(slot.old ? slot.old.value() : init()), read);",
  "},",
  "async awaited(label, text, init, make, read) {",
  "if (isDone) return make(await init());",
  "const slot = slotOf(label, text);",
  "return hold(slot, make(slot.old ? slot.old.value() : await init()), read);",
  "},",
  "done() { isDone = true; all.set(id, now); }",
  "};",
  "})"
].join(" ");

/** The parts of the parser's syntax nodes that are read here. */
const nodeSchema = z.looseObject({
  type: z.string(),
  start: z.number(),
  end: z.number()
});
const callSchema = z.extend(nodeSchema, {
  type: z.literal("CallExpression"),
  callee: z.looseObject({
    type: z.literal("MemberExpression"),
    object: z.looseObject({ name: z.literal("$") }),
    property: z.looseObject({ name: z.string() })
  }),
  arguments: z.array(
    z.looseObject({
      start: z.number(),
      end: z.number(),
      value: z.optional(z.unknown())
    })
  )
});
const programSchema = z.looseObject({ body: z.array(nodeSchema) });
const parserSchema = z.looseObject({
  parse: z.custom<(code: string, options: { ecmaVersion: "latest"; sourceType: "module" }) => unknown>(
    value => typeof value === "function"
  )
});

interface StateCall {
  call: z.infer<typeof callSchema>;
  label: string;
}

/** Whether an expression itself, not a function in it, holds a node of a type. */
function holds({ node, type }: { node: unknown; type: string }) {
  const waiting = [node];
  for (const next of waiting) {
    const { data: found } = nodeSchema.safeParse(next);
    const isLeftOut = !found || FUNCTION.test(found.type);
    if (isLeftOut) {
      continue;
    }

    if (found.type === type) {
      return true;
    }

    waiting.push(...Object.values(found).flat());
  }
  return false;
}

/** The outermost calls that make state. */
function stateCalls(tree: unknown) {
  const calls: StateCall[] = [];

  function visit({ node, label }: { node: unknown; label: string }) {
    const found = nodeSchema.safeParse(node);
    if (!found.success) {
      return;
    }

    const call = callSchema.safeParse(node);
    const name = call.data?.callee.property.name;
    if (call.data && name !== undefined && MAKERS.has(name)) {
      calls.push({
        call: call.data,
        label
      });
      return;
    }

    const isTag = name !== undefined && TAGS.has(name);
    const named = isTag ? String(call.data?.arguments[1]?.value) : label;
    for (const child of Object.values(found.data).flat()) {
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
 * @param root - The folder Svelte resolves from.
 */
export function createRuneKeeper(root: string) {
  const own = createRequire(path.join(root, "package.json"));
  const { parse } = parserSchema.parse(createRequire(own.resolve("svelte/compiler"))("acorn"));

  return function keepRunes({ code, id }: { code: string; id: string }) {
    const tree = programSchema.parse(
      parse(code, {
        ecmaVersion: "latest",
        sourceType: "module"
      })
    );
    const calls = stateCalls(tree).filter(({ call }) => {
      const [initial] = call.arguments;
      // A generator's state cannot be made in another function
      return (
        initial !== undefined &&
        !holds({
          node: initial,
          type: "YieldExpression"
        })
      );
    });
    const lastImport = tree.body.findLast(node => node.type === "ImportDeclaration");
    if (calls.length === 0 || !lastImport) {
      return code;
    }

    let result = code;
    // From the end, so that the earlier positions stay
    for (const { call, label } of calls.toSorted((first, second) => second.call.start - first.call.start)) {
      const [initial] = call.arguments;
      if (!initial) {
        continue;
      }

      const text = code.slice(initial.start, initial.end);
      const maker = call.callee.property.name;
      const read = maker === "state" ? ", $.get" : "";
      const isAwaited = holds({
        node: initial,
        type: "AwaitExpression"
      });
      const given = `${JSON.stringify(label)}, ${JSON.stringify(text)}`;
      const replaced = isAwaited
        ? `(await __runes.awaited(${given}, async () => (${text}), $.${maker}${read}))`
        : `__runes.rune(${given}, () => (${text}), $.${maker}${read})`;
      result = result.slice(0, call.start) + replaced + result.slice(call.end);
    }
    const keeper = ` const __runes = ${KEEPER}(${JSON.stringify(id)});`;
    const mapStart = result.lastIndexOf("\n//# sourceMappingURL=");
    const end = mapStart === -1 ? result.length : mapStart;
    return `${result.slice(0, lastImport.end)}${keeper}${result.slice(lastImport.end, end)}\n__runes.done();${result.slice(end)}`;
  };
}
