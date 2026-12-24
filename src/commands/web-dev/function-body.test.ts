import assert from "node:assert/strict";
import { SourceMap } from "node:module";
import { test } from "node:test";

import { functionBody } from "#commands/web-dev/function-body.ts";

const MODULE = "/extension/lib/value.ts";
/** `Function`, as the web runner makes one of a module's code. */
const FunctionOfText = Object.getPrototypeOf(() => {}).constructor;
/** Three lines of types come first in the source. */
const MAP = {
  version: 3,
  sources: [MODULE],
  names: [],
  mappings: "AAGA,OAAO,MAAM,QAAQ;AACrB,MAAM"
};
const CODE = `export const value = 1;\nthrow new Error("here");`;

function withMap(map: object) {
  const encoded = Buffer.from(JSON.stringify(map)).toString("base64");
  return `${CODE}\n//# sourceMappingURL=data:application/json;charset=utf-8;base64,${encoded}`;
}

test("the source map names the source's line for the line that the engine reports", async () => {
  const body = await functionBody({
    code: withMap(MAP),
    id: MODULE
  });
  const maps = [...body.matchAll(/sourceMappingURL=\S*base64,(?<encoded>\S+)/gu)];
  assert.equal(maps.length, 1);
  const map = new SourceMap(JSON.parse(Buffer.from(maps[0]?.groups?.["encoded"] ?? "", "base64").toString()));
  const run = new FunctionOfText("__vite_ssr_exportName__", `${body}\n//# sourceURL=${MODULE}`);
  let stack = "";
  try {
    run(() => {});
  } catch (error) {
    stack = String(Object(error).stack);
  }

  const [, line = "", column = ""] = /value\.ts:(\d+):(\d+)/u.exec(stack) ?? [];
  const entry = map.findEntry(Number(line) - 1, Number(column) - 1);
  assert.ok("originalLine" in entry);
  assert.equal(entry.originalLine + 1, 5);
});

test("code without a source map stays as it is transformed", async () => {
  const body = await functionBody({
    code: CODE,
    id: MODULE
  });
  assert.ok(!body.includes("sourceMappingURL"));
});
