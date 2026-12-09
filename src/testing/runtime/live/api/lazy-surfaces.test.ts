// A surface of the live API is required when first touched, so a swapped-in version of it is the one used
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

import { createLiveApi } from "#runtime/live-api.ts";
import { createFakeVscode } from "#testing/runtime/fake-vscode.ts";
import { replaceModule } from "#testing/runtime/replace-module.ts";

const require = createRequire(import.meta.url);
const LAZY = ["surfaces/views.ts", "surfaces/insets.ts", "webviews/markdown-string.ts", "custom/custom-editors.ts"].map(
  name => require.resolve(`#runtime/live/${name}`)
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
  assert.deepEqual(loaded(), [require.resolve("#runtime/live/surfaces/insets.ts")]);
  live.visibleViews();
  assert.equal(loaded().length, 2);
});

test("a version swapped in before the first touch is the one used", () => {
  const live = setUp();
  let begun = 0;
  const restore = replaceModule({
    file: require.resolve("#runtime/live/surfaces/insets.ts"),
    overrides: {
      createInsetKeeper: () => ({
        beginSwap: () => (begun += 1)
      })
    }
  });
  try {
    live.beginSwap();
    assert.equal(begun, 1);
  } finally {
    restore();
  }
});
