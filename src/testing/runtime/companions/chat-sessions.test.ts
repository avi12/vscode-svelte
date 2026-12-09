// A chat session type added to a running window is opened from a status bar item

import assert from "node:assert/strict";
import { test } from "node:test";

import { loadedSessions, standInForSessions } from "#runtime/companions/chat-sessions.cjs";

test("only a type the window did not load with gets an item, which goes with it", () => {
  const items: {
    text: string;
    command?: unknown;
    isDisposed: boolean;
  }[] = [];
  const vscode = {
    Uri: {
      from: (parts: { scheme: string }) => parts
    },
    window: {
      createStatusBarItem() {
        const item = {
          text: "",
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
  };
  const description = {
    contributes: {
      chatSessions: [{ type: "loaded" }]
    }
  };
  const standIns = loadedSessions(description);
  assert.ok(standIns);
  const contributes = {
    chatSessions: [
      { type: "loaded" },
      {
        type: "added",
        displayName: "Added"
      }
    ]
  };
  standInForSessions({
    vscode,
    standIns,
    contributes
  });
  standInForSessions({
    vscode,
    standIns,
    contributes
  });
  assert.deepEqual(
    items.map(({ text }) => text),
    ["$(comment-discussion) New Added session"]
  );

  standInForSessions({
    vscode,
    standIns,
    contributes: {}
  });
  assert.equal(items[0]?.isDisposed, true);
});
