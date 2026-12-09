// A kept terminal's pseudoterminal over a swap: closed and opened anew, or handing its process on.
import assert from "node:assert/strict";
import { test } from "node:test";

import type * as vscode from "vscode";

import type { HandoffPseudoterminal } from "#entrypoint/registrations/ui.ts";
import { createEventEmitter } from "#testing/runtime/fake-vscode.ts";
import { setUpLive } from "#testing/runtime/live/fakes/set-up.ts";

/** A pseudoterminal that logs what reaches it. */
function pseudoterminal({ version, log }: { version: string; log: string[] }) {
  const written = createEventEmitter<string>();
  const pty: vscode.Pseudoterminal = {
    onDidWrite: written.event,
    open: () => log.push(`${version} open`),
    close: () => log.push(`${version} close`),
    handleInput(data) {
      log.push(`${version} input ${data}`);
      written.fire(version);
    },
    setDimensions: ({ columns }) => log.push(`${version} columns ${columns}`)
  };
  return {
    pty,
    written
  };
}

test("a kept pseudoterminal's terminal runs the newest pty", async () => {
  const { fake, api, run, endGeneration } = setUpLive();
  const log: string[] = [];
  const output: string[] = [];
  const old = pseudoterminal({
    version: "old",
    log
  });
  const next = pseudoterminal({
    version: "new",
    log
  });
  function activate(pty: vscode.Pseudoterminal) {
    return run(() =>
      api.window.createTerminal({
        name: "Checks",
        pty
      })
    );
  }
  activate(old.pty);
  const relay = fake.terminals[0]?.creationOptions.pty;
  assert.ok(relay);
  relay.onDidWrite(data => output.push(data));
  relay.open({
    columns: 80,
    rows: 24
  });

  await endGeneration();
  activate(next.pty);
  relay.handleInput?.("a");
  relay.setDimensions?.({
    columns: 90,
    rows: 24
  });
  old.written.fire("stale");
  relay.close();

  assert.equal(fake.terminals.length, 1);
  assert.deepEqual(log, ["old open", "old close", "new open", "new input a", "new columns 90", "new close"]);
  assert.deepEqual(output, ["new"]);
});

/** A process that a pseudoterminal runs, which only `close` ends. */
interface Child {
  isRunning: boolean;
  owner: string | undefined;
}

function handoffPseudoterminal({
  version,
  log,
  handoffVersion = 1,
  failing
}: {
  version: string;
  log: string[];
  handoffVersion?: number;
  failing?: "handoff" | "adopt";
}) {
  let child: Child | undefined;
  function take(taken: Child) {
    child = taken;
    taken.owner = version;
  }
  return {
    ...pseudoterminal({
      version,
      log
    }).pty,
    handoffVersion,
    open() {
      log.push(`${version} open`);
      take({
        isRunning: true,
        owner: undefined
      });
    },
    close() {
      log.push(`${version} close ${child ? "its process" : "nothing"}`);

      if (child) {
        child.isRunning = false;
      }
    },
    handoff() {
      assert.ok(failing !== "handoff" && child, "handoff failed");
      log.push(`${version} handoff`);
      const handed = child;
      child = undefined;
      handed.owner = undefined;
      return handed;
    },
    adopt(state: Child, dimensions: vscode.TerminalDimensions | undefined) {
      assert.ok(failing !== "adopt", "adopt failed");
      log.push(`${version} adopt ${dimensions?.columns}`);
      take(state);
    }
  } satisfies HandoffPseudoterminal<Child>;
}

/** Opens a terminal on the first pseudoterminal and swaps to the second, then closes it. */
async function swapTerminal({ old, next }: { old: vscode.Pseudoterminal; next: vscode.Pseudoterminal }) {
  const { fake, api, run, endGeneration } = setUpLive();
  function activate(pty: vscode.Pseudoterminal) {
    return run(() =>
      api.window.createTerminal({
        name: "Checks",
        pty
      })
    );
  }
  activate(old);
  const relay = fake.terminals[0]?.creationOptions.pty;
  assert.ok(relay);
  relay.open({
    columns: 80,
    rows: 24
  });
  await endGeneration();
  activate(next);
  relay.close();
}

const HANDOFF_CASES = [
  {
    name: "adopts the old one's process, without close or open",
    next: {},
    expected: ["old open", "old handoff", "new adopt 80", "new close its process"],
    errors: 0
  },
  {
    name: "of another version is opened anew",
    next: {
      handoffVersion: 2
    },
    expected: ["old open", "old close its process", "new open", "new close its process"],
    errors: 0
  },
  {
    name: "that fails to adopt leaves the old one to end its process",
    next: {
      failing: "adopt"
    },
    expected: ["old open", "old handoff", "old adopt 80", "old close its process", "new open", "new close its process"],
    errors: 1
  }
] as const;

for (const { name, next, expected, errors } of HANDOFF_CASES) {
  test(`a pseudoterminal ${name}`, async context => {
    const logged = context.mock.method(console, "error", () => {});
    const log: string[] = [];
    await swapTerminal({
      old: handoffPseudoterminal({
        version: "old",
        log
      }),
      next: handoffPseudoterminal({
        version: "new",
        log,
        ...next
      })
    });

    assert.deepEqual(log, expected);
    assert.equal(logged.mock.callCount(), errors);
  });
}

test("a pseudoterminal whose handoff fails is closed, and the next one opened", async context => {
  const logged = context.mock.method(console, "error", () => {});
  const log: string[] = [];
  await swapTerminal({
    old: handoffPseudoterminal({
      version: "old",
      log,
      failing: "handoff"
    }),
    next: handoffPseudoterminal({
      version: "new",
      log
    })
  });

  assert.deepEqual(log, ["old open", "old close its process", "new open", "new close its process"]);
  assert.equal(logged.mock.callCount(), 1);
});

test("a pseudoterminal without a handoff is closed, though the next one can adopt", async () => {
  const log: string[] = [];
  await swapTerminal({
    old: pseudoterminal({
      version: "old",
      log
    }).pty,
    next: handoffPseudoterminal({
      version: "new",
      log
    })
  });

  assert.deepEqual(log, ["old open", "old close", "new open", "new close its process"]);
});

test("what a pseudoterminal starts stays with its terminal over a swap", () => {
  const { fake, api, handles, run } = setUpLive();
  const ended: string[] = [];
  function start(name: string) {
    handles.own({
      handle: name,
      cancel: () => ended.push(name)
    });
  }
  run(() => {
    start("generation's");
    return api.window.createTerminal({
      name: "Checks",
      pty: {
        onDidWrite: createEventEmitter<string>().event,
        open: () => start("terminal's"),
        close() {}
      }
    });
  });
  fake.terminals[0]?.creationOptions.pty?.open(undefined);

  handles.release({
    scope: undefined,
    generation: Number.MAX_SAFE_INTEGER
  });
  handles.release({
    scope: "background",
    generation: Number.MAX_SAFE_INTEGER
  });
  assert.deepEqual(ended, ["generation's"]);

  handles.dispose();
  assert.deepEqual(ended, ["generation's", "terminal's"]);
});
