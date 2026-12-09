// A companion written as built-in keeps its proposed APIs; where it did not, the stand-ins stay

import assert from "node:assert/strict";
import { test } from "node:test";

import { loadedSessions, standInForSessions } from "#runtime/companions/chat-sessions.cjs";
import { probeProposals } from "#runtime/companions/proposals-probe.cjs";

const PROPOSAL = "chatSessionsProvider";
const OWN_ID = "me.sample";

interface Extension {
  id: string;
  packageJSON: Record<string, unknown>;
}

const own: Extension = {
  id: OWN_ID,
  packageJSON: {
    contributes: {
      chatSessions: [{ type: "agent" }]
    },
    enabledApiProposals: [PROPOSAL]
  }
};

function carrier(proposals: string[]) {
  return {
    id: "me.sample-hot-gated-1",
    packageJSON: {
      contributes: {
        chatSessions: [{ type: "agent" }]
      },
      enabledApiProposals: proposals,
      isBuiltin: true
    }
  };
}

function windowWith(all: Extension[]) {
  const items: { isDisposed: boolean }[] = [];
  return {
    items,
    vscode: {
      extensions: {
        all
      },
      Uri: {
        from: (parts: unknown) => parts
      },
      window: {
        createStatusBarItem() {
          const item = {
            isDisposed: false,
            show() {},
            dispose() {
              item.isDisposed = true;
            }
          };
          items.push(item);
          return item;
        }
      }
    }
  };
}

const probing = {
  waitMilliseconds: 40,
  pollMilliseconds: 5
};
function description() {
  return {
    identifier: {
      value: OWN_ID
    },
    enabledApiProposals: [PROPOSAL],
    contributes: {}
  };
}

test("the probe passes for a companion that kept the proposals and ignores the extension itself", async () => {
  const { vscode } = windowWith([own, carrier([PROPOSAL])]);
  const results = await probeProposals({
    vscode,
    types: ["agent"],
    expected: [PROPOSAL],
    ownId: OWN_ID,
    ...probing
  });
  assert.equal(results.get("agent")?.state, "passed");
  assert.equal(results.get("agent")?.carrier, "me.sample-hot-gated-1");
});

test("the probe names the proposals VS Code cleared from a companion", async () => {
  const { vscode } = windowWith([own, carrier([])]);
  const results = await probeProposals({
    vscode,
    types: ["agent"],
    expected: [PROPOSAL],
    ownId: OWN_ID,
    ...probing
  });
  assert.deepEqual(results.get("agent"), {
    state: "filtered",
    carrier: "me.sample-hot-gated-1",
    missing: [PROPOSAL]
  });
});

test("the probe cannot verify what it never sees, and finds a companion that appears late", async () => {
  const { vscode } = windowWith([own]);
  const unseen = await probeProposals({
    vscode,
    types: ["agent"],
    expected: [PROPOSAL],
    ownId: OWN_ID,
    ...probing
  });
  assert.equal(unseen.get("agent")?.state, "unverifiable");
  const late = windowWith([own]);
  setTimeout(() => late.vscode.extensions.all.push(carrier([PROPOSAL])), 10);
  const seen = await probeProposals({
    vscode: late.vscode,
    types: ["agent"],
    expected: [PROPOSAL],
    ownId: OWN_ID,
    waitMilliseconds: 500,
    pollMilliseconds: 5
  });
  assert.equal(seen.get("agent")?.state, "passed");
});

test("the stand-in goes once the probe passes, and stays when it fails", async () => {
  const contributes = {
    chatSessions: [
      {
        type: "agent",
        displayName: "Agent"
      }
    ]
  };
  for (const [proposals, isGone] of [
    [[PROPOSAL], true],
    [[], false]
  ] as const) {
    const { vscode, items } = windowWith([own, carrier([...proposals])]);
    const standIns = loadedSessions(description());
    assert.ok(standIns);
    standInForSessions({
      vscode,
      standIns,
      contributes,
      ...probing
    });
    assert.equal(items.length, 1);
    assert.equal(items[0]?.isDisposed, false);
    await standIns.pending;
    assert.equal(items.at(-1)?.isDisposed, isGone);
  }
});

test("a type a companion carries gets no stand-in again, and one it stops carrying gets it back", async () => {
  const contributes = { chatSessions: [{ type: "agent" }] };
  const { vscode, items } = windowWith([own, carrier([PROPOSAL])]);
  const standIns = loadedSessions(description());
  assert.ok(standIns);
  standInForSessions({
    vscode,
    standIns,
    contributes,
    ...probing
  });
  await standIns.pending;
  const shown = items.length;
  standInForSessions({
    vscode,
    standIns,
    contributes,
    ...probing
  });
  assert.equal(items.length, shown);
  await standIns.pending;
  vscode.extensions.all.pop();
  standInForSessions({
    vscode,
    standIns,
    contributes: {},
    ...probing
  });
  assert.equal(items.length, shown);
});
