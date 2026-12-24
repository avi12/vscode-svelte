// Edits while one entrypoint fails: the calls that older versions of the others hold reach the newest functions, and
// what the failing one still runs stays with the version it runs
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { setImmediate } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";

import { setUpProject, until } from "./project.ts";

const HELD_GLOBAL = "oneFailingHeld";

/** An entrypoint whose first version hands out calls of the functions it reaches, and each version what one answers. */
function entrypoint({ name, own, last = "" }: { name: string; own: string; last?: string }) {
  return `import { read, value } from "../lib/shared.ts";
import { helper } from "../lib/${name}.ts";
function own() { return "${own}"; }
export default {
  kind: "extension",
  activate() {
    const held = globalThis.${HELD_GLOBAL} ??= {};
    held["${name}"] ??= () => [own(), helper(), read(), value];
    held["${name} reads"] = read();
  }
};
${last}`;
}

function helper(version: string) {
  return `function answer() { return "${version}"; }
export function helper() { return answer(); }
`;
}

function shared(version: string) {
  return `export function read() { return "${version}"; }
export const value = "${version}";
`;
}

describe("edits while one entrypoint fails", () => {
  const globals: Record<string, unknown> = globalThis;
  const { write, output } = setUpProject({
    "lib/shared.ts": shared("shared one"),
    "lib/working.ts": helper("helper one"),
    "lib/failing.ts": helper("helper one"),
    "entrypoints/working.ts": entrypoint({
      name: "working",
      own: "one"
    }),
    "entrypoints/failing.ts": entrypoint({
      name: "failing",
      own: "one"
    })
  });

  after(() => {
    delete globals[HELD_GLOBAL];
  });

  /** What the call that the first version of an entrypoint handed out answers. */
  function held(name: string) {
    const call: unknown = Object(globals[HELD_GLOBAL])[name];
    assert.ok(call instanceof Function);
    return call();
  }

  /** Waits until the held calls answer so, which an edit has them do. */
  async function answering(answers: Record<string, string[]>) {
    function seen() {
      return Object.fromEntries(Object.keys(answers).map(name => [name, held(name)]));
    }
    await until({
      isDone: () => isDeepStrictEqual(seen(), answers),
      describeWait: () => `${JSON.stringify(seen())}\n${output().join("\n")}`
    });
  }

  it("turns the others' calls over, but for the module that the failing one still runs", async () => {
    write({
      "entrypoints/failing.ts": entrypoint({
        name: "failing",
        own: "two",
        last: `throw new Error("not yet");`
      })
    });
    await until({
      isDone: () => output().join("\n").includes("Error: not yet"),
      describeWait: () => output().join("\n")
    });
    write({
      "entrypoints/working.ts": entrypoint({
        name: "working",
        own: "two"
      })
    });
    await answering({ working: ["two", "helper one", "shared one", "shared one"] });
    write({
      "lib/shared.ts": shared("shared two")
    });
    await until({
      isDone: () => Object(globals[HELD_GLOBAL])["working reads"] === "shared two",
      describeWait: () => output().join("\n")
    });
    // A later swap, so the one of the shared module is over
    write({
      "lib/working.ts": helper("helper two")
    });
    await answering({
      working: ["two", "helper two", "shared one", "shared one"],
      failing: ["one", "helper one", "shared one", "shared one"]
    });
  });

  it("turns all of them over once it runs", async () => {
    write({
      "entrypoints/failing.ts": entrypoint({
        name: "failing",
        own: "three"
      })
    });
    await answering({
      working: ["two", "helper two", "shared two", "shared two"],
      failing: ["three", "helper one", "shared two", "shared two"]
    });
  });

  it("reads what a module exported before the version of it that failed", async () => {
    const lineCount = output().length;
    write({
      "lib/shared.ts": `throw new Error("not mended");\n${shared("shared three")}`
    });
    function said() {
      return output().slice(lineCount).join("\n");
    }
    await until({
      isDone: () => ["working", "failing"].every(name => said().includes(`Kept the running version of ${name}`)),
      describeWait: said
    });
    // Whatever the swap does then, it does before a timer runs
    await setImmediate();
    assert.deepEqual(held("working"), ["two", "helper two", "shared two", "shared two"]);
    write({
      "lib/shared.ts": shared("shared four")
    });
    await answering({
      working: ["two", "helper two", "shared four", "shared four"],
      failing: ["three", "helper one", "shared four", "shared four"]
    });
  });
});
