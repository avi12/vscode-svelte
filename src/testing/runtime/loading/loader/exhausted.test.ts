import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { describe, it } from "node:test";

import type * as loaderModule from "#runtime/handle-exhaustion.ts";

const { loadWhenHandlesAllow, isExhausted, EXHAUSTED_RETRIES, FIRST_BACKOFF_MS }: typeof loaderModule = createRequire(
  import.meta.url
)("#runtime/handle-exhaustion.ts");

/** The error Node raises when the process holds as many files as it may. */
function exhausted() {
  return Object.assign(new Error("EMFILE: too many open files, open 'session.cjs'"), { code: "EMFILE" });
}

describe("loading the runtime in a host with no handles left", () => {
  it("tries again after a growing wait until the host has handles again", async () => {
    let calls = 0;
    const waited: number[] = [];
    const found = await loadWhenHandlesAllow({
      load() {
        calls++;

        if (calls < 3) {
          throw exhausted();
        }

        return "session";
      },
      async pause(milliseconds) {
        waited.push(milliseconds);
      }
    });
    assert.equal(found, "session");
    assert.deepEqual(waited, [FIRST_BACKOFF_MS, FIRST_BACKOFF_MS * 2]);
  });

  it("gives up with the host's error when the tries are spent", async () => {
    let calls = 0;
    await assert.rejects(
      loadWhenHandlesAllow({
        load() {
          calls++;
          throw exhausted();
        },
        async pause() {}
      }),
      /too many open files/u
    );
    assert.equal(calls, EXHAUSTED_RETRIES + 1);
  });

  it("recognises Node's package config wording, which has no code, and nothing else", () => {
    assert.equal(isExhausted(new Error("Cannot read package config x: too many open files.")), true);
    assert.equal(isExhausted(new Error("Cannot find module './x'")), false);
    assert.equal(isExhausted("EMFILE"), false);
  });

  it("does not retry another failure", async () => {
    let calls = 0;
    await assert.rejects(
      loadWhenHandlesAllow({
        load() {
          calls++;
          throw new SyntaxError("Unexpected token");
        },
        async pause() {}
      }),
      SyntaxError
    );
    assert.equal(calls, 1);
  });
});
