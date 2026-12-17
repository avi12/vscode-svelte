import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { AppliedKind, createProblemFeed } from "#runtime/host/problems/feed.ts";
import type { FeedStore } from "#runtime/host/problems/feed.ts";
import { createReporter } from "#runtime/host/problems/reporter.ts";

function memory() {
  const files = new Map<string, string>();
  const store: FeedStore = {
    append: (file, line) => files.set(file, `${files.get(file) ?? ""}${line}\n`),
    replace: (file, content) => files.set(file, content),
    read: file => files.get(file)
  };
  return {
    files,
    store
  };
}

function setup() {
  const { files, store } = memory();
  const shown: string[] = [];
  const hidden: string[] = [];
  const feed = createProblemFeed({
    plugin: "/ext",
    store,
    now: () => new Date("2026-01-01T00:00:00.000Z")
  });
  const reporter = createReporter({
    ...feed,
    show(problem) {
      shown.push(problem.detail);
      return () => hidden.push(problem.detail);
    }
  });
  return {
    files,
    shown,
    hidden,
    reporter
  };
}

describe("the problem reporter", () => {
  it("raises a build error that the next good batch recovers and takes down", () => {
    const { files, shown, hidden, reporter } = setup();
    const broken = reporter.batchEnded({
      failures: ["lib/a.ts"],
      applied: undefined
    });
    assert.equal(broken, undefined);
    assert.deepEqual(shown, ["lib/a.ts"]);
    const line = reporter.batchEnded({
      failures: [],
      applied: {
        kind: AppliedKind.SWAP,
        summary: "host: 1 module (lib/a.ts) (4 ms)"
      }
    });
    assert.equal(line, "applied host: 1 module (lib/a.ts) (4 ms)");
    assert.deepEqual(hidden, ["lib/a.ts"]);
    const states = (files.get("problems.jsonl") ?? "")
      .trim()
      .split("\n")
      .map(text => JSON.parse(text));
    assert.deepEqual(
      states.map(({ state, cause, source, severity }) => [state, cause, source, severity]),
      [
        ["raised", "transient", "svelte-hot", "error"],
        ["recovered", "transient", "svelte-hot", "error"]
      ]
    );
    assert.equal(JSON.parse(files.get("last-applied.json") ?? "").kind, "swap");
  });

  it("shows one notification at a time while the error stands", () => {
    const { shown, hidden, reporter } = setup();
    reporter.batchEnded({
      failures: ["a"],
      applied: undefined
    });
    reporter.batchEnded({
      failures: ["b"],
      applied: undefined
    });
    assert.deepEqual(shown, ["a", "b"]);
    assert.deepEqual(hidden, ["a"]);
  });
});
