import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { FILE_SIZE_LIMIT, isSizes, judgeSizes, tightenBaseline, Verdict } from "./baseline.ts";
import { countCodeLines } from "./count-lines.ts";
import { isMeasuredPath } from "./source-files.ts";

describe("isMeasuredPath", () => {
  it("measures source files of every root", () => {
    for (const path of ["src/a.ts", "src/runtime/a.cjs", "scripts/a.ts", "tooling/crates/a/src/a.rs"]) {
      assert.equal(isMeasuredPath(path), true, path);
    }
  });

  it("skips tests, generated and vendored files, and everything else", () => {
    const skipped = [
      "src/a.test.ts",
      "src/testing/a.ts",
      "tooling/crates/a/src/a/tests.rs",
      "tooling/crates/a/tests/a.rs",
      "src/shared/api/types.generated.ts",
      "scripts/api/proposed/vscode.d.ts",
      "docs/a.ts",
      "src/a.json"
    ];
    for (const path of skipped) {
      assert.equal(isMeasuredPath(path), false, path);
    }
  });
});

describe("countCodeLines", () => {
  function count({ path, lines }: { path: string; lines: string[] }) {
    return countCodeLines({
      path,
      text: lines.join("\n")
    });
  }

  it("skips blank lines and comment-only lines", () => {
    const lines = ["// note", "", "const a = 1;", "/* block", "still comment */", "const b = 2; // end", "/** doc */"];
    assert.equal(
      count({
        path: "a.ts",
        lines
      }),
      2
    );
  });

  it("drops cfg(test) modules and declarations from Rust", () => {
    const lines = [
      "fn a() {}",
      "#[cfg(test)]",
      "mod tests {",
      "    fn t() {",
      "    }",
      "}",
      "#[cfg(test)]",
      "mod more_tests;",
      "fn b() {}"
    ];
    assert.equal(
      count({
        path: "a.rs",
        lines
      }),
      2
    );
  });

  it("counts a Svelte file's script, template and style, without HTML comments", () => {
    const lines = ["<script>", "</script>", "<!-- note -->", "<p>a</p>", "<style>", "</style>"];
    assert.equal(
      count({
        path: "A.svelte",
        lines
      }),
      5
    );
  });
});

describe("judgeSizes", () => {
  const recorded = FILE_SIZE_LIMIT + 100;

  function verdicts({ size, baseline }: { size: number; baseline?: number }) {
    return judgeSizes({
      sizes: {
        "a.ts": size
      },
      baseline: baseline
        ? {
            "a.ts": baseline
          }
        : {}
    }).map(finding => finding.verdict);
  }

  it("fails a new file over the limit, not one at it", () => {
    assert.deepEqual(
      verdicts({
        size: FILE_SIZE_LIMIT + 1
      }),
      [Verdict.FAIL]
    );
    assert.deepEqual(
      verdicts({
        size: FILE_SIZE_LIMIT
      }),
      []
    );
  });

  it("fails a recorded file that grew and reports one that shrank", () => {
    assert.deepEqual(
      verdicts({
        size: recorded + 1,
        baseline: recorded
      }),
      [Verdict.FAIL]
    );
    assert.deepEqual(
      verdicts({
        size: recorded - 1,
        baseline: recorded
      }),
      [Verdict.SHRUNK]
    );
  });
});

describe("tightenBaseline", () => {
  it("lowers sizes, drops files within the limit, and never adds or raises", () => {
    const tightened = tightenBaseline({
      sizes: {
        "shrunk.ts": 600,
        "fixed.ts": 400,
        "grown.ts": 900,
        "new.ts": 700
      },
      baseline: {
        "shrunk.ts": 800,
        "fixed.ts": 800,
        "grown.ts": 800
      }
    });
    assert.deepEqual(tightened, {
      "shrunk.ts": 600,
      "grown.ts": 800
    });
  });
});

describe("isSizes", () => {
  it("takes positive line counts by path only", () => {
    assert.equal(
      isSizes({
        "a.ts": 1
      }),
      true
    );
    assert.equal(
      isSizes({
        "a.ts": 0
      }),
      false
    );
    assert.equal(isSizes([]), false);
  });
});
