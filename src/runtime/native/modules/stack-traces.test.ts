import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";

import typescript from "typescript";

import { createModuleGraph } from "./module-graph.cjs";

const FILE = path.join(tmpdir(), "vscode-hot-traces", "fail.ts");
const MODULE_ID = FILE.replaceAll("\\", "/");
/** The line of the `throw` in {@link sourceWith} without lines added above it. */
const FAILING_LINE = 8;

/** The types and blank lines go in the compiled code, so every position below them moves. */
function sourceWith(linesAbove: number) {
  return `${"\n".repeat(linesAbove)}interface Unused {
  name: string;

  size: number;
}

export function fail(): never {
  throw new Error("broken");
}
export const top = () => fail();
`;
}

/** A graph of one module, whose source an edit replaces. */
function createFixture({ context, token }: { context: TestContext; token: string }) {
  let linesAbove = 0;
  const graph = createModuleGraph({
    fetchCode: async () =>
      typescript.transpileModule(sourceWith(linesAbove), {
        fileName: "fail.ts",
        compilerOptions: {
          target: typescript.ScriptTarget.ESNext,
          module: typescript.ModuleKind.ESNext,
          inlineSourceMap: true
        }
      }).outputText,
    staticOf: () => [],
    dynamicOf: () => [],
    fileOf: () => FILE,
    api: {},
    preamble: "const origin=1;",
    token
  });
  const hooks = registerHooks(graph.hooks);
  function close() {
    hooks.deregister();
    graph.close();
  }
  context.after(close);
  return {
    graph,
    close,
    /** Edits the module and swaps it in, answering what runs the new version. */
    async swap(added: number) {
      linesAbove = added;
      const module = graph.evaluatedModules.getModuleById(MODULE_ID);
      if (module) {
        graph.evaluatedModules.invalidateModule(module);
      }

      const exported: { top: () => never } = Object(await graph.load(MODULE_ID));
      return exported.top;
    }
  };
}

function stackOf(run: () => never) {
  try {
    return run();
  } catch (error) {
    return error instanceof Error ? String(error.stack) : "";
  }
}

function assertLine({ stack, line }: { stack: string; line: number }) {
  assert.match(stack, /^Error: broken\n/);
  assert.ok(stack.includes(`${FILE}:${line}:`), stack);
  assert.ok(!stack.includes("?vscode-hot="), stack);
}

test("a host module's frames name the source's lines", async context => {
  const { graph, swap } = createFixture({
    context,
    token: "traced00"
  });

  assertLine({
    stack: stackOf(await swap(0)),
    line: FAILING_LINE
  });
  assert.equal(graph.evaluatedModules.getModuleById(MODULE_ID)?.stackName, FILE);
});

test("a swap maps the new version, and keeps no more than the one before it", async context => {
  const { swap } = createFixture({
    context,
    token: "traced01"
  });
  const first = await swap(0);
  const second = await swap(2);

  assertLine({
    stack: stackOf(second),
    line: FAILING_LINE + 2
  });
  assertLine({
    stack: stackOf(first),
    line: FAILING_LINE
  });
  const third = await swap(5);
  assertLine({
    stack: stackOf(third),
    line: FAILING_LINE + 5
  });
  assert.ok(stackOf(first).includes("?vscode-hot="), "the first version's map is dropped");
});

test("a replaced runner's hook goes with the last graph", async context => {
  const before = Error.prepareStackTrace;
  const previous = createFixture({
    context,
    token: "traced02"
  });
  await previous.swap(0);
  const next = createFixture({
    context,
    token: "traced03"
  });
  const run = await next.swap(1);
  previous.close();

  assertLine({
    stack: stackOf(run),
    line: FAILING_LINE + 1
  });
  next.close();
  assert.equal(Error.prepareStackTrace, before);
});
