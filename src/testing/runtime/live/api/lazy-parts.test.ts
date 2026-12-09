// The live API's surfaces are required, at their current version, when first touched; none loads when it is made
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

import { createLiveApi } from "#runtime/live-api.ts";
import { createStore } from "#runtime/swap/kernel.ts";
import { createFakeVscode } from "#testing/runtime/fake-vscode.ts";
import { replaceModule } from "#testing/runtime/replace-module.ts";

const require = createRequire(import.meta.url);
const SURFACES = {
  generation: "generation/generation.ts",
  forward: "generation/forward.ts",
  handles: "handles/registry.ts",
  kept: "kept/index.ts",
  surfaces: "surfaces/surfaces.ts",
  shownPages: "webviews/shown-pages.ts",
  pageClient: "webviews/page-client/clients.ts",
  own: "extensions/own.ts"
};
const files = new Map(Object.entries(SURFACES).map(([name, path]) => [name, require.resolve(`#runtime/live/${path}`)]));

function unloadAll() {
  for (const file of files.values()) {
    delete require.cache[file];
  }
}

function setUp(store = createStore()) {
  const fake = createFakeVscode();
  const module = Object.assign(Object.create(null), fake.module, {
    extensions: {
      getExtension: () => undefined,
      all: []
    }
  });
  return createLiveApi({
    vscode: module,
    swapMessage: "liveSwap",
    hasPageClient: true,
    store
  });
}

function loaded() {
  return [...files]
    .filter(([, file]) => file in require.cache)
    .map(([name]) => name)
    .sort();
}

test("making the live API loads none of its surfaces", () => {
  unloadAll();
  setUp();
  assert.deepEqual(loaded(), []);
});

test("reading a namespace loads generation and forward, and no other surface", () => {
  unloadAll();
  const live = setUp();
  assert.ok(live.api.window);
  assert.deepEqual(loaded(), ["forward", "generation"]);
});

test("reading a member that live/kept/ answers loads kept, which brings its own dependencies", () => {
  unloadAll();
  const live = setUp();
  assert.equal(typeof live.api.window.createOutputChannel, "function");
  assert.ok(loaded().includes("kept"));
  assert.equal(loaded().includes("own"), false);
});

test("reading a member that is not kept's does not load kept", () => {
  unloadAll();
  const live = setUp();
  assert.equal(typeof live.api.window.registerWebviewViewProvider, "function");
  assert.equal(typeof live.api.EventEmitter, "function");
  assert.equal(loaded().includes("kept"), false);
});

test("the extensions lookups load their module when read, and no sooner", () => {
  unloadAll();
  const live = setUp();
  assert.ok(live.api.extensions);
  assert.equal(loaded().includes("own"), false);
  assert.equal(live.api.extensions.getExtension("a.b"), undefined);
  assert.ok(loaded().includes("own"));
});

test("the handles load on their first touch, without the generation they ask only when it runs", () => {
  unloadAll();
  const live = setUp();
  live.handles.noteCommand(["x"]);
  assert.deepEqual(loaded(), ["handles"]);
});

test("a module swapped in before its first touch is the one used", () => {
  unloadAll();
  const live = setUp();
  const restore = replaceModule({
    file: require.resolve("#runtime/live/extensions/own.ts"),
    overrides: {
      createExtensionLookups: () => ({
        getExtension: () => "swapped",
        all: []
      })
    }
  });
  try {
    assert.equal(live.api.extensions.getExtension("a.b"), "swapped");
  } finally {
    restore();
  }
});

test("a version made on the store of another shares its api object and its kept state", () => {
  const store = createStore();
  const first = setUp(store);
  const second = setUp(store);
  assert.equal(first.api, second.api);
  assert.equal(first.api.default, second.api);
  const channel = first.api.window.createOutputChannel("shared");
  assert.ok(channel);
  assert.equal(second.api.window.createOutputChannel("shared"), channel);
});

test("a second version's api answers from the second version once it is touched", () => {
  const store = createStore();
  const first = setUp(store);
  assert.ok(first.api.window);
  const second = setUp(store);
  assert.equal(second.api.window, first.api.window);
});
