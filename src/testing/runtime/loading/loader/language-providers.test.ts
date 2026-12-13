import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { leafSource } from "#testing/runtime/loader-fixture.ts";

import { setUpLoader, waitFor } from "./harness.ts";

/** An extension whose hover and completion providers answer from the leaf's version and a data file. */
const EXTENSION = `import * as vscode from "vscode";
import words from "./words.json";
import { version } from "./leaf.ts";
const state = Reflect.get(globalThis, "loaderTest");
export function start(context: { subscriptions: { dispose(): void }[] }) {
  state.events.push(\`activate \${version}\`);
  context.subscriptions.push(
    vscode.languages.registerHoverProvider("*", { provideHover: () => \`hover \${version} \${words.words}\` }),
    vscode.languages.registerCompletionItemProvider("*", { provideCompletionItems: () => [\`row \${version} \${words.words}\`] })
  );
}
export function stop() {}
`;

describe("the language feature providers of an extension swap with its code and its data", defineTests);

function defineTests() {
  const { fixture, state, edit, sinceLastStep } = setUpLoader();

  function answers() {
    const hover: unknown = state.providers?.["hover"]?.at(-1);
    const completion: unknown = state.providers?.["completion"]?.at(-1);
    return {
      hovers: state.providers?.["hover"]?.length,
      rows: state.providers?.["completion"]?.length,
      hover:
        hover instanceof Object && "provideHover" in hover && hover.provideHover instanceof Function
          ? hover.provideHover()
          : undefined,
      completion:
        completion instanceof Object &&
        "provideCompletionItems" in completion &&
        completion.provideCompletionItems instanceof Function
          ? completion.provideCompletionItems()
          : undefined
    };
  }

  it("answers the next request with the first version's code", async () => {
    const { writeFileSync } = await import("node:fs");
    writeFileSync(
      fixture.source("words.json"),
      JSON.stringify({
        words: "one"
      })
    );
    await edit({
      name: "extension.ts",
      content: EXTENSION
    });
    await waitFor({
      condition: () => state.providers?.["hover"]?.length === 1,
      description: "the providers"
    });
    sinceLastStep();
    assert.deepEqual(answers(), {
      hovers: 1,
      rows: 1,
      hover: "hover 1 one",
      completion: ["row 1 one"]
    });
  });

  it("answers the next request with the edited code, leaving one provider, not the old one beside it", async () => {
    await edit({
      name: "leaf.ts",
      content: leafSource({ version: 2 })
    });
    await waitFor({
      condition: () => state.events.includes("activate 2"),
      description: "generation 2"
    });
    assert.deepEqual(answers(), {
      hovers: 1,
      rows: 1,
      hover: "hover 2 one",
      completion: ["row 2 one"]
    });
  });

  it("answers the next request with an edited data file the provider imports", async () => {
    const { writeFileSync } = await import("node:fs");
    writeFileSync(
      fixture.source("words.json"),
      JSON.stringify({
        words: "two"
      })
    );
    await waitFor({
      condition: () => answers().hover === "hover 2 two",
      description: "the new data"
    });
    assert.deepEqual(answers(), {
      hovers: 1,
      rows: 1,
      hover: "hover 2 two",
      completion: ["row 2 two"]
    });
  });
}
