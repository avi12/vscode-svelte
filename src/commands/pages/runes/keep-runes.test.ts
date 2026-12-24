// A swap of a rune module evaluates it anew: its `$state` goes on
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("../../../../", import.meta.url));
const scripts = path.join(root, "../intellij-svelte/tooling/crates/web-hot/browser");
const runtime = import.meta.resolve("svelte/internal/client");

/** What each evaluates its state from: `await` in the module, in a function of a value, and as a word. */
function awaitingSource(step: number) {
  return `using opened = { [Symbol.dispose]() {} };
let count = $state(await Promise.resolve(0));
let api = $state({ calls: 0, load: async () => { await 1; } });
let word = $state("await");
export function* made() { let given = $state(yield 1); given += 1; yield given; }
export function bump() { count += ${step}; api.calls += ${step}; word += "ed"; }
export function read() { return [count, api.calls, word]; }
`;
}

function source(step: number) {
  return `let count = $state(0);
export const list = $state([]);
class Counter { total = $state(10); }
export const counter = new Counter();
export function bump() { count += ${step}; list.push(count); counter.total += ${step}; }
export function read() { return [count, [...list], counter.total]; }
let edited = $state(${step});
export function version() { edited += 0; return edited; }
`;
}

/** A script that `web-hot` starts its compiler's process with. */
function scriptOf(name: string) {
  return readFileSync(path.join(scripts, name), "utf8");
}

/** Compiles in the process `web-hot` compiles in, with the hook `dev` preloads. */
function startCompiler() {
  const hook = pathToFileURL(fileURLToPath(new URL("compiler-hook.ts", import.meta.url))).href;
  const child = spawn(process.execPath, ["--input-type=module", "--eval", scriptOf("compiler.mjs"), "--", root], {
    cwd: root,
    env: {
      ...process.env,
      NODE_OPTIONS: `--import=${hook}`,
      WEB_HOT_SETTINGS: "export function createSvelteSettings() { return {}; }",
      WEB_HOT_STRIP_TYPES: scriptOf("strip-types.mjs"),
      WEB_HOT_SYNTAX: scriptOf("svelte-syntax.mjs")
    },
    stdio: ["pipe", "pipe", "inherit"]
  });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  return {
    async compile(text: string) {
      child.stdin.write(
        `${JSON.stringify({
          requestId: 1,
          kind: "svelte",
          id: "/project/counter.svelte.js",
          source: text
        })}\n`
      );
      const { value } = await lines.next();
      const { code, error } = JSON.parse(String(value));
      assert.equal(error, undefined);
      return code;
    },
    async close() {
      child.stdin.end();
      await once(child, "exit");
    }
  };
}

/** Evaluates each version of a rune module that a swap would, one after the other. */
function startEvaluating({ context, sourceOf }: { context: TestContext; sourceOf: (step: number) => string }) {
  const folder = mkdtempSync(path.join(tmpdir(), "vscode-svelte-runes-"));
  const compiler = startCompiler();
  context.after(async () => {
    await compiler.close();
    rmSync(folder, {
      recursive: true,
      force: true
    });
  });

  return async function evaluate(step: number) {
    const code = await compiler.compile(sourceOf(step));
    const file = path.join(folder, `version-${step}.mjs`);
    writeFileSync(file, code.replace("'svelte/internal/client'", JSON.stringify(runtime)));
    return import(pathToFileURL(file).href);
  };
}

test("state goes on over a swap, in the new code, and an edited initial value applies", async context => {
  const evaluate = startEvaluating({
    context,
    sourceOf: source
  });
  const first = await evaluate(1);
  first.bump();
  assert.deepEqual(first.read(), [1, [1], 11]);
  const second = await evaluate(5);
  assert.deepEqual(second.read(), [1, [1], 11]);
  assert.equal(second.version(), 5);
  second.bump();
  assert.deepEqual(second.read(), [6, [1, 6], 16]);
});

test("state that awaits its initial value goes on too, as does one that only holds the word", async context => {
  const evaluate = startEvaluating({
    context,
    sourceOf: awaitingSource
  });
  const first = await evaluate(1);
  first.bump();
  assert.deepEqual(first.read(), [1, 1, "awaited"]);
  const second = await evaluate(5);
  assert.deepEqual(second.read(), [1, 1, "awaited"]);
  second.bump();
  assert.deepEqual(second.read(), [6, 6, "awaiteded"]);
  const generated = second.made();
  generated.next();
  assert.equal(generated.next(2).value, 3);
});
