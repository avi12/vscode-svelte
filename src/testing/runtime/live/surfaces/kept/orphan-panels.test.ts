import assert from "node:assert/strict";
import { test } from "node:test";

import { createOrphanPanels } from "#runtime/live/orphan-panels.cjs";

test("only the tabs of earlier panels that no serializer restores are closed", async () => {
  function tab(viewType: string) {
    return {
      input: {
        viewType: `mainThreadWebview-${viewType}`
      }
    };
  }
  const dead = tab("sample.preview");
  const closed: unknown[] = [];
  const stored = new Map([["vscodeSvelte.panelViewTypes", ["sample.preview", "sample.restored"]]]);
  const panels = createOrphanPanels({
    window: {
      createWebviewPanel: () => undefined,
      registerWebviewPanelSerializer: () => undefined,
      tabGroups: {
        all: [{ tabs: [dead, tab("sample.restored"), tab("other.panel"), { input: undefined }] }],
        close: tabs => closed.push(...tabs)
      }
    },
    state: {
      get: key => stored.get(key),
      update: (key, value) => stored.set(key, value)
    }
  });
  panels.overrides.registerWebviewPanelSerializer("sample.restored", {});
  panels.overrides.createWebviewPanel("sample.new");

  await panels.close();

  assert.deepEqual(closed, [dead]);
  assert.deepEqual(stored.get("vscodeSvelte.panelViewTypes"), ["sample.preview", "sample.restored", "sample.new"]);
});
