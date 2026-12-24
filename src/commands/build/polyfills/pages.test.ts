import assert from "node:assert/strict";
import { test } from "node:test";
import { createContext, runInContext } from "node:vm";

import { builtPages } from "#testing/build/built-pages.ts";
import { workerScriptIn } from "#testing/build/worker-script.ts";

const SMALL = 'import"./vscode-svelte-polyfills.js";';
const TEMPORAL = 'import"./vscode-svelte-temporal.js";';

test("the pages load what they use and the window lacks, each chunk by itself", async context => {
  const { names, read } = await builtPages({
    context,
    files: {
      "utils/shared.ts":
        'export const total = (...parts: number[]) => Math.sumPrecise(parts);\nconsole.log("shared");\n',
      "entrypoints/clock/main.ts": [
        'import { total } from "../../utils/shared.ts";',
        "document.title = Temporal.Now.plainDateISO().toString() + total(1);",
        ""
      ].join("\n"),
      "entrypoints/sum/main.ts":
        'import { total } from "../../utils/shared.ts";\ndocument.title = String(total(0.1, 0.2));\n',
      "entrypoints/plain/main.ts": 'document.title = ["a"].join();\n'
    }
  });
  const shared = names.find(name => name.startsWith("shared-")) ?? "";
  assert.ok(read(shared).startsWith(SMALL));
  assert.ok(read("clock.js").startsWith(TEMPORAL));
  assert.doesNotMatch(read("sum.js") + read("plain.js"), /vscode-svelte-/u);

  // The large one is a file of its own, all of which is there before the page's `load` event
  assert.match(read("vscode-svelte-temporal.js"), /PlainDate/u);
  assert.doesNotMatch(read("vscode-svelte-temporal.js"), /\bawait\b|\bimport\b/u);

  const page = createContext({});
  runInContext(`delete Math.sumPrecise;${read("vscode-svelte-polyfills.js")}`, page);
  assert.equal(runInContext("Math.sumPrecise([1e20, 0.1, -1e20])", page), 0.1);
});

test("a page's worker brings them inside, so it misses no message while it would wait", async context => {
  const { names, read } = await builtPages({
    context,
    files: {
      "entrypoints/clock/main.ts":
        'new Worker(new URL("./job.ts", import.meta.url), { type: "module" }).postMessage("go");\n',
      "entrypoints/clock/job.ts": "onmessage = () => postMessage([Temporal.Now.instant(), Math.sumPrecise([1])]);\n"
    }
  });
  const worker = workerScriptIn(read(names.find(name => name.startsWith("job-")) ?? ""));
  assert.match(worker, /^\(\(\)=>\{/u);
  assert.match(worker, /PlainDate/u);
  assert.doesNotMatch(worker, /\bawait\b|\bimport\b/u);
  assert.ok(names.every(name => !name.startsWith("vscode-svelte-")));
});

test("a worker's script without an import has one copy of Temporal, whichever way it is reached", async context => {
  const { names, read } = await builtPages({
    context,
    files: {
      "entrypoints/clock/main.ts": 'new Worker(new URL("./job.ts", import.meta.url));\n',
      "entrypoints/clock/job.ts": "postMessage(new Date(0).toTemporalInstant() instanceof Temporal.Instant);\n"
    }
  });
  const worker = workerScriptIn(read(names.find(name => name.startsWith("job-")) ?? ""));
  assert.equal(worker.split("Cannot convert bigint").length, 2);
  const answers: unknown[] = [];
  const scope = createContext({
    postMessage: (answer: unknown) => answers.push(answer)
  });
  runInContext(`delete globalThis.Temporal; delete Date.prototype.toTemporalInstant;${worker}`, scope);
  assert.deepEqual(answers, [true]);
});

test("a page keeps the polyfills of its own code when another one imports all of them", async context => {
  const files = {
    "entrypoints/first/main.ts": 'document.title = String(new Map([["a", 1]]).getOrInsert("a", 2));\n',
    "entrypoints/second/main.ts": 'import "vscode-svelte/es";\ndocument.title = "second";\n'
  };
  const { read } = await builtPages({
    context,
    files
  });
  assert.ok(read("first.js").startsWith(SMALL));
  assert.match(read("second.js"), /getOrInsert/u);

  const refusing = await builtPages({
    context,
    files: {
      ...files,
      "vscode-svelte.config.ts": "export default { polyfills: false };\n"
    }
  });
  assert.deepEqual(
    refusing.missing.map(({ files: users, names }) => [users, names]),
    [[["entrypoints/first/main.ts"], ["Map.prototype.getOrInsert", "WeakMap.prototype.getOrInsert"]]]
  );
});

test("pages that need nothing get no file more", async context => {
  const { names, read } = await builtPages({
    context,
    files: {
      "entrypoints/plain/main.ts": 'document.title = ["a"].join();\n'
    }
  });
  assert.deepEqual(names, ["plain.js"]);
  assert.match(read("plain.js"), /^document\.title=/u);
});
