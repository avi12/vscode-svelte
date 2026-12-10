// The table of lazily answered members is held to what live/kept/ and live/extensions/ really export
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

import { createStore } from "#runtime/swap/kernel.ts";
import { createFakeVscode } from "#testing/runtime/fake-vscode.ts";

const require = createRequire(import.meta.url);
const { EXTENSION_MEMBERS, KEPT_MEMBERS } = require("#runtime/live/lazy/members.ts");
const { createGeneration } = require("#runtime/live/generation/generation.ts");
const { createKept } = require("#runtime/live/kept/index.ts");
const { createExtensionLookups } = require("#runtime/live/extensions/own.ts");

function realKept() {
  const store = createStore();
  const { namespaces }: { namespaces: Record<string, object> } = createKept({
    vscode: createFakeVscode().module,
    generation: createGeneration({ store }),
    surfaces: {},
    createPanel: () => undefined,
    registerSerializer: () => undefined,
    swapMessage: "liveSwap",
    store,
    lasting: {},
    isContributed: () => true
  });
  return namespaces;
}

function sorted(keys: PropertyKey[]) {
  return keys.map(String).sort();
}

test("every namespace kept replaces is in the table, with exactly its functions", () => {
  const real = realKept();
  assert.deepEqual(Object.keys(KEPT_MEMBERS).sort(), Object.keys(real).sort());
  for (const [namespace, names] of Object.entries<PropertyKey[]>(KEPT_MEMBERS)) {
    assert.deepEqual(
      sorted(names),
      sorted([
        ...Object.getOwnPropertyNames(real[namespace] ?? {}),
        ...Object.getOwnPropertySymbols(real[namespace] ?? {})
      ]),
      namespace
    );
  }
});

test("the extension lookups are exactly the table's names", () => {
  const store = createStore();
  const lookups = createExtensionLookups({
    extensions: {
      getExtension: () => undefined,
      all: []
    },
    generation: createGeneration({ store }),
    store,
    manifest: () => undefined,
    ownId: () => undefined
  });
  assert.deepEqual([...EXTENSION_MEMBERS].sort(), Object.keys(lookups).sort());
});
