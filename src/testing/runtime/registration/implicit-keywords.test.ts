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

async function activated({
  definitions,
  implicitDocs
}: {
  definitions: object[];
  implicitDocs: {
    cssKeywords: boolean;
    htmlAttributes: boolean;
  };
}) {
  const { vscode, selectors } = fakeVscode();
  const extension = createExtension({
    vscode: Object.assign(JSON.parse("{}"), vscode),
    implicitDocs,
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

const CSS_ONLY = {
  cssKeywords: true,
  htmlAttributes: false
};
const NOTHING = {
  cssKeywords: false,
  htmlAttributes: false
};
const EXPLICIT = {
  kind: "symbolDocs",
  selector: ["svelte", "css"],
  symbols: []
};

describe("the CSS keywords of an extension", () => {
  it("are documented with no defineSymbolDocs at all", async () => {
    const selectors = await activated({
      definitions: [],
      implicitDocs: CSS_ONLY
    });
    assert.equal(selectors.length, 1);
  });

  it("are documented once when an entrypoint already documents CSS symbols", async () => {
    const selectors = await activated({
      definitions: [EXPLICIT],
      implicitDocs: CSS_ONLY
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
      implicitDocs: CSS_ONLY
    });
    assert.equal(selectors.length, 2);
  });

  it("are not documented when the plugin config turns them off", async () => {
    const selectors = await activated({
      definitions: [],
      implicitDocs: NOTHING
    });
    assert.equal(selectors.length, 0);
  });

  it("document the HTML attributes too, once, and each part left out when an entrypoint brings it", async () => {
    const both = {
      cssKeywords: true,
      htmlAttributes: true
    };
    assert.deepEqual(
      await activated({
        definitions: [],
        implicitDocs: both
      }),
      [["css", "scss", "less", "svelte", "html", "svelte"]]
    );
    const htmlOnly = await activated({
      definitions: [
        {
          kind: "symbolDocs",
          selector: ["html"],
          htmlAttributes: true,
          cssKeywords: false
        }
      ],
      implicitDocs: both
    });
    assert.deepEqual(htmlOnly, [["html"], ["css", "scss", "less", "svelte"]]);
  });
});
