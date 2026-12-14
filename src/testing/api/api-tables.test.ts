import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { DECISIONS } from "#shared/api/decisions.ts";
import { createPresenceGuard } from "#shared/api/presence.ts";
import { allApiTables } from "#shared/api/tables.generated.ts";
import { Decision, isMember, isNamespaceTable, Kind, TOP_LEVEL } from "#shared/api/types.generated.ts";

// The exact member counts are the Rust generator's golden test (`cargo test -p vscode-api`)
const members = allApiTables().flatMap(table =>
  table.members.map(member => ({
    namespace: table.namespace,
    ...member
  }))
);

describe("the generated API tables", () => {
  it("are valid rows of the shapes the Rust model emits", () => {
    assert.ok(allApiTables().every(isNamespaceTable));
    assert.ok(allApiTables().every(table => table.members.every(isMember)));
  });

  it("carry the decision table's rule on every listed member, and the default on the rest", () => {
    const byPath = new Map(
      members.map(row => [row.namespace === TOP_LEVEL ? row.name : `${row.namespace}.${row.name}`, row])
    );
    for (const [path, entry] of Object.entries(DECISIONS)) {
      assert.equal(byPath.get(path)?.decision, entry.decision, path);
      assert.equal(byPath.get(path)?.parity, entry.parity, path);
    }
    assert.equal(members.filter(row => row.parity !== undefined).length, Object.keys(DECISIONS).length);
    assert.ok(members.filter(row => row.parity === undefined).every(row => row.decision === Decision.VSCODE));
  });

  it("guard a member's presence from its row, with no typeof", () => {
    const run = {
      name: "run",
      kind: Kind.FUNCTION,
      decision: Decision.VSCODE
    } as const;
    const flag = {
      name: "flag",
      kind: Kind.VALUE,
      decision: Decision.VSCODE
    } as const;
    assert.equal(createPresenceGuard(run)({ run() {} }), true);
    assert.equal(createPresenceGuard(run)({}), false);
    assert.equal(createPresenceGuard(run)({ run: 1 }), false);
    assert.equal(createPresenceGuard(flag)({ flag: undefined }), true);
    assert.equal(createPresenceGuard(flag)({}), false);
  });
});
