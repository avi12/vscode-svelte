import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { leafSource } from "#testing/runtime/loader-fixture.ts";

import { setUpLoader, waitFor } from "./harness.ts";

describe("work in flight when an edit swaps the code", defineTests);

function defineTests() {
  const { state, edit } = setUpLoader();

  it("carries on into what the new code exports once the wait is over", async () => {
    const gate = Promise.withResolvers<void>();
    state.gate = gate.promise;
    // Started by generation 1, and waiting as a request does for its response
    const running = state.commands["thread.play"]?.();
    await edit({
      name: "leaf.ts",
      content: leafSource({ version: 2 })
    });
    await waitFor({
      condition: () => state.events.includes("activate 2"),
      description: "generation 2"
    });
    gate.resolve();
    await running;
    // The command is generation 1's closure, but what it reads from another module is what runs now
    assert.equal(state.played, 2);
  });
}

describe("a burst of edits", defineBurstTests);

function defineBurstTests() {
  const { state, edit } = setUpLoader();

  it("applies each generation once, in the order the edits were made, and ends on the last", async () => {
    const versions = [2, 3, 4];
    for (const version of versions) {
      await edit({
        name: "leaf.ts",
        content: leafSource({ version })
      });
    }

    await waitFor({
      condition: () => state.events.includes("activate 4"),
      description: "the last generation"
    });
    const activations = state.events.filter(event => event.startsWith("activate "));
    // A batch may take two edits as one, but never runs one twice or out of order
    assert.deepEqual(activations, [...new Set(activations)]);
    assert.deepEqual(activations, [...activations].sort());
    assert.equal(activations.at(-1), "activate 4");
    const stops = state.events.filter(event => event.startsWith("deactivate "));
    assert.equal(stops.length, activations.length - 1);
  });
}

describe("a class with #private members whose module is edited", defineClassTests);

function defineClassTests() {
  const { state, edit, output } = setUpLoader();

  /** The entry builds one `Gauge` of the leaf's when it starts. */
  const entrySource = `import { Gauge, version } from "./leaf.ts";
const state = Reflect.get(globalThis, "loaderTest");
export function start() {
  state.events.push(\`activate \${version}\`);
  state.gauge = new Gauge();
  state.events.push(\`gauge \${version}\`);
}
export function stop() {
  state.events.push(\`deactivate \${version}\`);
}
`;

  /** One version of the leaf. */
  function leaf(version: number) {
    return `export const version = ${version};
export const throwsOnActivate = false;
export const throwsOnDeactivate = false;
export class Gauge {
  #reading = ${version};
  read() { return this.#reading; }
}
`;
  }

  it("is replaced by the restart of the entrypoints that import it, and the log says so", async () => {
    await edit({
      name: "leaf.ts",
      content: leaf(1)
    });
    await edit({
      name: "extension.ts",
      content: entrySource
    });
    await waitFor({
      condition: () => state.events.includes("gauge 1"),
      description: "the entry on the class"
    });
    const first: { read(): number } = Object(state)["gauge"];
    assert.equal(first.read(), 1);
    await edit({
      name: "leaf.ts",
      content: leaf(2)
    });
    await waitFor({
      condition: () => state.events.includes("gauge 2"),
      description: "the second generation"
    });
    const second: { read(): number } = Object(state)["gauge"];
    assert.equal(second.read(), 2);
    assert.ok(
      output().some(line => line.includes("hold #private members")),
      output().join("\n")
    );
  });
}
