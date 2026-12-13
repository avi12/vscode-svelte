import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { describe, it } from "node:test";

import { setUpLoader, waitFor } from "./harness.ts";

/** An extension that reads its data once, when it activates, with `fs`. */
const EXTENSION = `import * as vscode from "vscode";
import { readFileSync } from "node:fs";
import { version } from "./leaf.ts";
const state = Reflect.get(globalThis, "loaderTest");
export function start(context: { subscriptions: { dispose(): void }[] }) {
  const words = JSON.parse(readFileSync(new URL("./words.json", import.meta.url), "utf8")).words;
  state.events.push(\`activate \${version} \${words}\`);
  context.subscriptions.push(vscode.languages.registerHoverProvider("*", { provideHover: () => \`hover \${words}\` }));
}
export function stop() {}
`;

function words(text: string) {
  return JSON.stringify({
    words: text
  });
}

describe("a file a host module reads with fs runs the module again when it is edited", defineTests);

function defineTests() {
  const { fixture, state, edit } = setUpLoader();

  function hover() {
    const provider: unknown = state.providers?.["hover"]?.at(-1);
    return provider instanceof Object && "provideHover" in provider && provider.provideHover instanceof Function
      ? provider.provideHover()
      : undefined;
  }

  it("reads it when the extension activates", async () => {
    writeFileSync(fixture.source("words.json"), words("one"));
    await edit({
      name: "extension.ts",
      content: EXTENSION
    });
    await waitFor({
      condition: () => state.events.includes("activate 1 one"),
      description: "the first read"
    });
    assert.equal(hover(), "hover one");
  });

  it("reads it again when it is edited, without an edit of any code", async () => {
    writeFileSync(fixture.source("words.json"), words("two"));
    await waitFor({
      condition: () => state.events.includes("activate 1 two"),
      description: "the activation after the data edit"
    });
    assert.equal(hover(), "hover two");
    assert.equal(state.providers?.["hover"]?.length, 1);
  });

  it("does nothing for a write that leaves the file as it was", async () => {
    const before = state.events.length;
    writeFileSync(fixture.source("words.json"), words("two"));
    await new Promise(resolve => setTimeout(resolve, 600));
    assert.equal(state.events.length, before);
  });
}
