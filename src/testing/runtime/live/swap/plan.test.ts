import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { PlanKind, planSwap, restart, RestartReason, RestartScope, SWAP } from "#runtime/host/changes/plan.ts";
import type { EditState, RuntimeChange } from "#runtime/host/changes/plan.ts";

const MAIN = {
  name: "main",
  file: "/ext/entrypoints/main.ts"
};
const WORKER = {
  name: "worker",
  file: "/ext/entrypoints/worker.ts"
};

/** What the swapper knows when `edits` arrive: both entrypoints run, nothing failed. */
function editState(overrides: Partial<EditState> = {}) {
  return {
    discovered: [MAIN, WORKER],
    running: new Map([
      [MAIN.name, MAIN.file],
      [WORKER.name, WORKER.file]
    ]),
    failed: [],
    failedEdits: [],
    staleFiles: [],
    ...overrides
  };
}

/** The edit matrix: what a person does to the extension, and what the swapper knew when it arrived. */
const EDITS: Record<
  string,
  {
    state: EditState;
    ids: string[];
  }
> = {
  "an edit no host module imports": {
    state: editState(),
    ids: ["/ext/readme.md"]
  },
  "an edit of a leaf both entrypoints import": {
    state: editState({ staleFiles: [MAIN.file, WORKER.file] }),
    ids: ["/ext/lib/leaf.ts"]
  },
  "an edit of one entrypoint": {
    state: editState({ staleFiles: [WORKER.file] }),
    ids: [WORKER.file]
  },
  "an edit after a failed start retries the failed one": {
    state: editState({
      failed: ["main"],
      failedEdits: ["/ext/lib/bad.ts"]
    }),
    ids: ["/ext/readme.md"]
  },
  "a file coming or going does not retry a failed one": {
    state: editState({
      failed: ["main"],
      failedEdits: ["/ext/lib/bad.ts"]
    }),
    ids: []
  },
  "a new entrypoint file": {
    state: editState({
      discovered: [
        MAIN,
        WORKER,
        {
          name: "extra",
          file: "/ext/entrypoints/extra.ts"
        }
      ]
    }),
    ids: []
  },
  "a removed entrypoint file": {
    state: editState({ discovered: [MAIN] }),
    ids: []
  },
  "an entrypoint whose file was renamed": {
    state: editState({
      discovered: [
        MAIN,
        {
          name: "worker",
          file: "/ext/entrypoints/job.ts"
        }
      ]
    }),
    ids: []
  }
};

/** A change of the runtime's own modules, and what the signal asked. */
const RUNTIME: Record<string, RuntimeChange> = {
  "nothing changed": {
    modules: [],
    restart: SWAP
  },
  "a module no unit holds": {
    modules: ["live/surfaces/views.cjs"],
    restart: SWAP
  },
  "the store data the entrypoints hold": {
    modules: ["swap/store-data.cjs"],
    restart: SWAP
  },
  "the module runner": {
    modules: ["native/native-runner.cjs"],
    restart: SWAP
  },
  "the relay": {
    modules: ["relay/relay.cjs"],
    restart: SWAP
  },
  "the relay and the runner": {
    modules: ["relay/relay.cjs", "companions/follow.cjs"],
    restart: SWAP
  },
  "the loader alone": {
    modules: ["loader.cjs"],
    restart: SWAP
  },
  "the loader beside another module": {
    modules: ["loader.cjs", "live/surfaces/views.cjs"],
    restart: SWAP
  },
  "a restart the signal asked for": {
    modules: ["live/surfaces/views.cjs"],
    restart: restart(RestartReason.REQUESTED)
  },
  "a restart with the loader alone": {
    modules: ["loader.cjs"],
    restart: restart(RestartReason.OPTIONS_CHANGED)
  }
};

describe("planSwap of edits", () => {
  for (const [name, { state, ids }] of Object.entries(EDITS)) {
    it(`golden plan: ${name}`, context => {
      context.assert.snapshot(
        planSwap({
          state,
          changes: {
            ids
          }
        })
      );
    });
  }
});

describe("planSwap of the runtime's modules", () => {
  for (const [name, changes] of Object.entries(RUNTIME)) {
    it(`golden plan: ${name}`, context => {
      context.assert.snapshot(planSwap({ changes }));
    });
  }
});

describe("planSwap decisions", () => {
  const decisions: [string, () => ReturnType<typeof planSwap>, Record<string, unknown>][] = [
    [
      "an untouched extension plans nothing",
      () =>
        planSwap({
          state: editState(),
          changes: {
            ids: ["/ext/readme.md"]
          }
        }),
      {
        kind: PlanKind.SWAP,
        isNoop: true
      }
    ],
    [
      "a stale entrypoint starts anew",
      () =>
        planSwap({
          state: editState({ staleFiles: [MAIN.file] }),
          changes: {
            ids: [MAIN.file]
          }
        }),
      {
        kind: PlanKind.SWAP,
        isNoop: false,
        start: [MAIN]
      }
    ],
    [
      "the store data restarts everything",
      () =>
        planSwap({
          changes: {
            modules: ["swap/store-data.cjs"],
            restart: SWAP
          }
        }),
      {
        kind: PlanKind.RESTART_HOST,
        scope: RestartScope.EVERYTHING
      }
    ],
    [
      "the runner restarts the host on a new runner",
      () =>
        planSwap({
          changes: {
            modules: ["native/options.cjs"],
            restart: SWAP
          }
        }),
      {
        kind: PlanKind.RESTART_HOST,
        scope: RestartScope.RUNNER
      }
    ],
    [
      "the loader alone waits for a reload",
      () =>
        planSwap({
          changes: {
            modules: ["loader.cjs"],
            restart: SWAP
          }
        }),
      { kind: PlanKind.PENDING_RELOAD }
    ],
    [
      "the relay is closed without a restart",
      () =>
        planSwap({
          changes: {
            modules: ["relay/relay.cjs"],
            restart: SWAP
          }
        }),
      {
        kind: PlanKind.SWAP,
        closesRelay: true
      }
    ]
  ];
  for (const [name, plan, expected] of decisions) {
    it(name, () => {
      const made: Record<string, unknown> = { ...plan() };
      for (const [key, value] of Object.entries(expected)) {
        assert.deepEqual(made[key], value);
      }
    });
  }

  it("a restart request keeps the reason it was asked with", () => {
    const plan = planSwap({
      changes: {
        modules: ["live/surfaces/views.cjs"],
        restart: restart(RestartReason.OPTIONS_CHANGED)
      }
    });
    assert.equal(plan.kind, PlanKind.RESTART_HOST);
    assert.deepEqual(plan.kind === PlanKind.RESTART_HOST && plan.restart, restart(RestartReason.OPTIONS_CHANGED));
  });
});
