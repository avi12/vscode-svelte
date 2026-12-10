import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { COMPLETE_MARK, tryLoadGraph, verify } from "#runtime/host/guard/graph.ts";
import { Reason } from "#runtime/host/state/result.ts";

/** A script no other test has verified, so the cache holds nothing of it yet. */
function uniqueScript(label: string) {
  return `// ${label} ${Math.random()}\nconsole.log(1);\n`;
}

describe("the graph checks a source once per content", () => {
  it("parses the same bytes once, and again when they change", () => {
    let parses = 0;
    function parse() {
      parses += 1;
    }
    const source = uniqueScript("once");
    assert.equal(
      verify({
        source,
        isScript: true,
        parse
      }),
      undefined
    );
    assert.equal(
      verify({
        source,
        isScript: true,
        parse
      }),
      undefined
    );
    assert.equal(parses, 1);

    assert.equal(
      verify({
        source: `${source}// edited\n`,
        isScript: true,
        parse
      }),
      undefined
    );
    assert.equal(parses, 2);
  });

  it("remembers a verdict of failure too, so a broken file is not parsed again either", () => {
    let parses = 0;
    function parse() {
      parses += 1;
      throw new SyntaxError("Unexpected token");
    }
    const source = uniqueScript("broken");
    assert.equal(
      verify({
        source,
        isScript: true,
        parse
      }),
      "Unexpected token"
    );
    assert.equal(
      verify({
        source,
        isScript: true,
        parse
      }),
      "Unexpected token"
    );
    assert.equal(parses, 1);
  });

  it("calls a module without its last line partly written, and a script is judged by its syntax alone", () => {
    assert.match(
      verify({
        source: uniqueScript("cut"),
        isScript: false
      }) ?? "",
      /only partly written/
    );
    assert.equal(
      verify({
        source: `${uniqueScript("whole")}
${COMPLETE_MARK}
`,
        isScript: false
      }),
      undefined
    );
  });

  it("the cache is by content, not by file: one source verified as a script is judged again as a module", () => {
    const source = uniqueScript("both");
    assert.equal(
      verify({
        source,
        isScript: true,
        parse() {}
      }),
      undefined
    );
    assert.notEqual(
      verify({
        source,
        isScript: false
      }),
      undefined
    );
  });
});

describe("loading the graph", () => {
  it("answers the modules as a result, with a handle that adopts them", () => {
    const loaded = tryLoadGraph();
    assert.equal(loaded.ok, true);
    assert.ok(loaded.ok && typeof loaded.value.adopt === "function");
  });

  it("names the kind of reason a failure carries", () => {
    assert.equal(Reason.GRAPH_BROKEN, "graph-broken");
  });
});
