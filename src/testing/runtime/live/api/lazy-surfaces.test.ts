// A surface of the live API is required when first touched, so a swapped-in version of it is the one used
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

import { createLiveApi } from "#runtime/live-api.cjs";
import { createFakeVscode } from "#testing/runtime/fake-vscode.ts";

const require = createRequire(import.meta.url);
const LAZY = ["views.cjs", "insets.cjs", "markdown-string.cjs", "custom/custom-editors.cjs"].map(name =>
  require.resolve(`#runtime/live/${name}`)
);

function setUp() {
  const fake = createFakeVscode();
  return createLiveApi({
    vscode: fake.module,
    swapMessage: "liveSwap"
  });
}

function loaded() {
  return LAZY.filter(file => file in require.cache);
}

test("making the live API loads none of the lazy surfaces", () => {
  for (const file of LAZY) {
    delete require.cache[file];
  }

  setUp();
  assert.deepEqual(loaded(), []);
});

test("a surface loads on its first touch, and no other does", () => {
  for (const file of LAZY) {
    delete require.cache[file];
  }

  const live = setUp();
  live.beginSwap();
  assert.deepEqual(loaded(), [require.resolve("#runtime/live/insets.cjs")]);
  live.visibleViews();
  assert.equal(loaded().length, 2);
});

test("a version swapped in before the first touch is the one used", () => {
  const file = require.resolve("#runtime/live/insets.cjs");
  const exported: { createInsetKeeper: unknown } = require(file);
  const original = exported.createInsetKeeper;
  const live = setUp();
  let begun = 0;
  exported.createInsetKeeper = () => ({
    beginSwap: () => (begun += 1)
  });
  try {
    live.beginSwap();
    assert.equal(begun, 1);
  } finally {
    exported.createInsetKeeper = original;
  }
});
