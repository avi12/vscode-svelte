import assert from "node:assert/strict";
import { test } from "node:test";

import { manifestKeybinding } from "./shortcut.ts";

test("a shortcut in Chrome's form becomes the manifest's", () => {
  assert.equal(manifestKeybinding("Ctrl+Alt+G"), "ctrl+alt+g");
  assert.equal(manifestKeybinding("Command+K, Ctrl+C"), "cmd+k ctrl+c");
  assert.equal(manifestKeybinding("ctrl+alt+n"), "ctrl+alt+n");
  assert.equal(manifestKeybinding("cmd+alt+k"), "cmd+alt+k");
});

test("each key of a platform form is converted and the when is kept", () => {
  assert.deepEqual(
    manifestKeybinding({
      key: "Ctrl+J",
      mac: "Command+J",
      when: "editorFocus"
    }),
    {
      key: "ctrl+j",
      mac: "cmd+j",
      when: "editorFocus"
    }
  );
});
