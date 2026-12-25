import assert from "node:assert/strict";
import path from "node:path";
import { afterEach, mock, test } from "node:test";

import { runGenerator } from "./generate.ts";

const ROOT = path.resolve(import.meta.dirname, "..");

afterEach(() => {
  mock.restoreAll();
  process.exitCode = 0;
});

/** What a generator says when the data at `source`, a path from the repository, is not here. */
function complaintWithout(source: string) {
  const said = mock.method(console, "error", () => {});
  runGenerator({
    command: "gen:sample",
    name: "sample",
    source: path.join(ROOT, source),
    outputs: () => assert.fail("nothing is made without its source")
  });
  assert.equal(process.exitCode, 1);
  return String(said.mock.calls[0]?.arguments);
}

test("a missing sibling is to be checked out, by its name", () => {
  assert.match(complaintWithout("../no-such-sibling/src"), /; check out no-such-sibling beside this repository$/u);
});

test("a missing package is to be installed", () => {
  assert.match(
    complaintWithout("node_modules/no-such-package/dist"),
    /no-such-package.dist is not here; run bun install$/u
  );
});

test("a missing file of this repository is only named", () => {
  assert.match(complaintWithout("src/no-such-folder"), /no-such-folder is not here$/u);
});
