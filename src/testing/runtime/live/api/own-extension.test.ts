// What a live-developed extension reads of itself: its mode, its manifest
import assert from "node:assert/strict";
import { test } from "node:test";

import { createPlanApplier } from "#runtime/companions/apply.cjs";
import { createLiveApi } from "#runtime/live-api.cjs";
import { createStore } from "#runtime/swap/kernel.cjs";
import { createFakeVscode } from "#testing/runtime/fake-vscode.ts";

const OWN_ID = "me.sample";
const ExtensionMode = {
  Production: 1,
  Development: 2,
  Test: 3
};

/** VS Code with an installed copy that contributes nothing. */
function setUp() {
  const listed = [
    {
      id: "Me.Sample",
      packageJSON: {},
      isActive: true
    }
  ];
  const vscode = Object.assign(
    { ...createFakeVscode().module },
    {
      ExtensionMode,
      extensions: {
        getExtension: (id: string) => listed.find(one => one.id.toLowerCase() === id.toLowerCase()),
        all: listed
      }
    }
  );
  const description: Record<string, unknown> = {
    contributes: {
      commands: ["first"]
    }
  };
  const store = createStore();
  function version() {
    return createLiveApi({
      vscode: Object(vscode),
      swapMessage: "liveSwap",
      manifest: () => description,
      ownId: () => OWN_ID,
      store
    });
  }
  return {
    description,
    version
  };
}

test("the context says the extension is in development, but under tests", () => {
  const live = setUp().version();
  function modeOf(extensionMode: number) {
    const context = {
      extensionMode,
      subscriptions: []
    };
    const own = live.wrapContext({
      context,
      subscriptions: []
    });
    return [
      own.extensionMode,
      live.wrapContext({
        context: {
          ...context
        }
      }).extensionMode
    ];
  }

  assert.deepEqual(modeOf(ExtensionMode.Production), [ExtensionMode.Development, ExtensionMode.Development]);
  assert.deepEqual(modeOf(ExtensionMode.Test), [ExtensionMode.Test, ExtensionMode.Test]);
});

test("the extension looks itself up with the manifest as it is now", () => {
  const { description, version } = setUp();
  const { api } = version();
  function own() {
    return Object(api).extensions.getExtension(OWN_ID);
  }
  assert.deepEqual(own().packageJSON, {
    contributes: {
      commands: ["first"]
    }
  });
  assert.equal(own().isActive, true);

  description["contributes"] = { commands: ["second"] };

  assert.deepEqual(own().packageJSON.contributes, { commands: ["second"] });
  assert.deepEqual(Object(api).extensions.all[0].packageJSON.contributes, { commands: ["second"] });
});

test("each plan reaches the description other extensions are handed too, where VS Code keeps it apart", async () => {
  const own: Record<string, unknown> = {};
  const listed: Record<string, unknown> = {};
  let plan = "";
  const apply = createPlanApplier(
    Object({
      vscode: {
        extensions: {
          getExtension: () => ({ packageJSON: listed })
        }
      },
      context: {
        extension: {
          id: OWN_ID,
          packageJSON: own
        }
      },
      visibleViews: () => [],
      log() {},
      onAdded() {},
      readPlan: () => plan,
      io: {}
    })
  );

  for (const command of ["first", "second"]) {
    const contributes = {
      commands: [command],
      "markdown.markdownItPlugins": true
    };
    plan = JSON.stringify({
      contributes,
      extensions: []
    });
    await apply();

    for (const description of [own, listed]) {
      assert.deepEqual(Object(description["contributes"]).commands, [command]);
    }
  }
});
