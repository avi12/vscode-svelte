import assert from "node:assert/strict";
import { test } from "node:test";

import { retainedVersions } from "./retained.ts";

test("counts what Node loaded and warns once, when either limit is passed", () => {
  const warnings: string[] = [];
  const retained = retainedVersions({
    limits: {
      VERSIONS: 2,
      SOURCE_MEBIBYTES: 1
    },
    warn: message => warnings.push(message)
  });
  retained.loaded("a");
  retained.loaded("bb");
  assert.deepEqual(warnings, []);
  retained.loaded("c");
  retained.loaded("d");
  assert.equal(warnings.length, 1);
  assert.match(warnings[0] ?? "", /3 versions/u);
  assert.deepEqual(retained.totals(), {
    versions: 4,
    sourceBytes: 5
  });
});

test("the source size alone passes the limit", () => {
  const warnings: string[] = [];
  const retained = retainedVersions({
    limits: {
      VERSIONS: 100,
      SOURCE_MEBIBYTES: 1
    },
    warn: message => warnings.push(message)
  });
  retained.loaded("x".repeat(2 * 1024 * 1024));
  assert.equal(warnings.length, 1);
});
