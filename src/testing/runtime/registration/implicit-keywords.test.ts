import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { describe, it } from "node:test";
import { setImmediate } from "node:timers/promises";

import type * as lifecycle from "#runtime/entrypoints/lifecycle.ts";

const load = createRequire(import.meta.url);
const { createExtension }: typeof lifecycle = load("#runtime/entrypoints/lifecycle.ts");

function fakeVscode() {
  const selectors: unknown[] = [];
  const disposable = {
    dispose() {}
  };
  const vscode = {
    languages: {
      registerHoverProvider(selector: unknown) {
        selectors.push(selector);
        return disposable;
      },
      registerCompletionItemProvider: () => disposable
    },
    extensions: {
      getExtension: () => undefined
    },
    commands: {
      executeCommand: async () => undefined
    }
  };
  return {
    vscode,
    selectors
  };
}

async function activated({ definitions, isCssKeywords }: { definitions: object[]; isCssKeywords: boolean }) {
  const { vscode, selectors } = fakeVscode();
  const extension = createExtension({
    vscode: Object.assign(JSON.parse("{}"), vscode),
    isCssKeywords,
    entrypoints: definitions.map((definition, index) => ({
      name: `d${index}`,
      load: async () => ({
        default: definition
      })
    }))
  });
  await extension.activate(
    Object.assign(JSON.parse("{}"), {
      subscriptions: []
    })
  );
  await setImmediate();
  return selectors;
}

const EXPLICIT = {
  kind: "symbolDocs",
  selector: ["svelte", "css"],
  symbols: []
};

describe("the CSS keywords of an extension", () => {
  it("are documented with no defineSymbolDocs at all", async () => {
    const selectors = await activated({
      definitions: [],
      isCssKeywords: true
    });
    assert.equal(selectors.length, 1);
  });

  it("are documented once when an entrypoint already documents CSS symbols", async () => {
    const selectors = await activated({
      definitions: [EXPLICIT],
      isCssKeywords: true
    });
    assert.deepEqual(selectors, [["svelte", "css"]]);
  });

  it("come implicitly when that entrypoint turned them off", async () => {
    const selectors = await activated({
      definitions: [
        {
          ...EXPLICIT,
          cssKeywords: false
        }
      ],
      isCssKeywords: true
    });
    assert.equal(selectors.length, 2);
  });

  it("are not documented when the plugin config turns them off", async () => {
    const selectors = await activated({
      definitions: [],
      isCssKeywords: false
    });
    assert.equal(selectors.length, 0);
  });
});
