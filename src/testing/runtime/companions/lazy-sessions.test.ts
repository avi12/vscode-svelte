// Chat session handling loads only for an extension that declares chat sessions

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const SESSIONS = require.resolve("#runtime/companions/chat-sessions.cjs");
const { createPlanApplier } = require("#runtime/companions/apply.cjs");

/** An applier of `plan`, over a window whose own description is `description`. */
function applier({ plan, description }: { plan: object; description: object }) {
  return createPlanApplier({
    vscode: {
      version: "1.149.0",
      extensions: {
        getExtension: () => undefined
      },
      window: {
        createStatusBarItem: () => ({
          show() {},
          dispose() {}
        })
      },
      Uri: {
        from: (parts: unknown) => parts
      }
    },
    context: {
      extension: {
        packageJSON: description
      }
    },
    visibleViews: () => [],
    log() {},
    onAdded() {},
    readPlan: () => JSON.stringify(plan),
    io: {
      readList: async () => [],
      changeList: async () => undefined,
      touch: async () => [],
      locate: (location: string) => location,
      isInstalling: false
    }
  });
}

const base = {
  prefix: "me.sample-hot-",
  overlapping: [],
  extensions: []
};

test("a plan that names no chat session never loads the module that handles them", async () => {
  await applier({
    description: {
      contributes: {}
    },
    plan: {
      ...base,
      contributes: {
        commands: []
      }
    }
  })();
  assert.equal(SESSIONS in require.cache, false);
});

test("a plan that declares one loads it on first use", async () => {
  await applier({
    description: {
      contributes: {}
    },
    plan: {
      ...base,
      contributes: {
        chatSessions: [{ type: "agent" }]
      }
    }
  })();
  assert.equal(SESSIONS in require.cache, true);
});
