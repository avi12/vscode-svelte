import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";

import { functionEvaluator } from "#runtime/native/modules/evaluator/function-evaluator.ts";

const SLOW = "await new Promise(resolve => setTimeout(resolve, 5));";

interface Written {
  imports: string[];
  /** Its own code, which may `await`. */
  code?: string;
}

/** Imports `roots` at the same time and answers the modules in the order that they ran, or fails when they hang. */
async function runOrder({ modules, roots }: { modules: Record<string, Written>; roots: string[] }) {
  const ran: string[] = [];
  const { importModule } = functionEvaluator({
    isProject: () => true,
    versionOf: async id => ({
      id,
      url: `file:///${id}`,
      file: id
    }),
    takeSource(url) {
      const id = url.replace("file:///", "");
      const { imports = [], code = "" } = modules[id] ?? {};
      return [
        "return (async () => {",
        ...imports.map(name => `await __vite_ssr_import__("${name}");`),
        `const waiting = __vite_ssr_ready__(${code !== ""}); if (waiting) await waiting;`,
        code,
        `__vite_ssr_import_meta__.hot("${id}");`,
        "})();"
      ].join("\n");
    },
    hotOf: () => (id: string) => ran.push(id)
  });
  let isOver = false;
  const all = Promise.all(roots.map(importModule)).finally(() => {
    isOver = true;
  });
  all.catch(() => {});
  for (let turn = 0; turn < 1000 && !isOver; turn++) {
    await setImmediate();
  }
  assert.ok(isOver, `They wait for each other, and only ${ran.join(" ")} ran`);
  await all;
  return ran.join(" ");
}

const CYCLE = {
  a: {
    imports: ["b"]
  },
  b: {
    imports: ["a"]
  }
};

test("the two ends of a cycle imported at the same time run as the first of the imports has them", async () => {
  assert.equal(
    await runOrder({
      modules: CYCLE,
      roots: ["a", "b"]
    }),
    "b a"
  );
  assert.equal(
    await runOrder({
      modules: CYCLE,
      roots: ["b", "a"]
    }),
    "a b"
  );
});

test("so do those that also wait for a top-level await", async () => {
  const slow = {
    imports: [],
    code: SLOW
  };
  assert.equal(
    await runOrder({
      modules: {
        slow,
        a: {
          imports: ["slow", "b"]
        },
        b: {
          imports: ["slow", "a"]
        }
      },
      roots: ["a", "b"]
    }),
    "slow b a"
  );
});

test("each import between three ends of a cycle that would never end is let go", async () => {
  const order = await runOrder({
    modules: {
      a: {
        imports: ["b", "c"]
      },
      b: {
        imports: ["c", "a"]
      },
      c: {
        imports: ["a", "b"]
      }
    },
    roots: ["a", "b", "c"]
  });
  assert.equal(order.at(-1), "a");
});
