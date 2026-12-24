import assert from "node:assert/strict";
import { test } from "node:test";
import { createContext, runInContext } from "node:vm";

import { installerOf } from "#es/catalog.ts";
import { POLYFILLS, Realm } from "#es/polyfills.ts";

import { scriptOf } from "./bundle.ts";

test("a script finds the engine's globals behind the names of the code it goes ahead of", async () => {
  const script = await scriptOf({
    source: installerOf(POLYFILLS.filter(({ realm }) => realm !== Realm.PAGE)),
    target: "es2024"
  });
  const page = createContext({});
  const names: string[] = runInContext(
    `delete Iterator.concat; delete Map.prototype.getOrInsert; Object.getOwnPropertyNames(globalThis)`,
    page
  );
  const shadowed = [...names].filter(name => /^[A-Z]/u.test(name) && name !== "NaN" && name !== "Infinity");
  assert.ok(shadowed.includes("Reflect"));
  runInContext(`(function () {\n${script};\nvar ${shadowed.join(", ")};\n})()`, page);
  assert.equal(runInContext("[...Iterator.concat([1], [new Map().getOrInsert(1, 2)])].join()", page), "1,2");
});
