import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { filterOptions } from "#components/forms/tree-filter.ts";

const options = [
  {
    label: "Claude Code",
    options: [
      {
        value: "opus",
        label: "Claude Opus"
      },
      {
        value: "default",
        label: "Default model",
        detail: "(Claude Sonnet)"
      }
    ]
  },
  {
    value: "copilot",
    label: "Microsoft Copilot"
  }
];

function labels(query: string) {
  return filterOptions({
    options,
    query
  }).flatMap(entry => ("options" in entry ? entry.options : [entry]).map(option => option.label));
}

describe("filterOptions", () => {
  it("keeps everything without a query", () => {
    assert.deepEqual(labels("  "), ["Claude Opus", "Default model", "Microsoft Copilot"]);
  });

  it("matches a label or a detail, in any case", () => {
    assert.deepEqual(labels("SONNET"), ["Default model"]);
    assert.deepEqual(labels("microsoft"), ["Microsoft Copilot"]);
  });

  it("keeps a whole group that matches by name", () => {
    assert.deepEqual(labels("claude code"), ["Claude Opus", "Default model"]);
  });

  it("drops what matches nothing", () => {
    assert.deepEqual(labels("gemini"), []);
  });
});
