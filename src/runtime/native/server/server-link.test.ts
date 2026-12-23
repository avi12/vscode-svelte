import assert from "node:assert/strict";
import { test } from "node:test";

import { startServer } from "./server-link.ts";

/** What a server that prints `output` and ends made this side do. */
async function run(output: string) {
  const received: unknown[] = [];
  const unreadable: string[] = [];
  const link = startServer({
    binary: process.execPath,
    args: ["-e", `process.stdout.write(${JSON.stringify(output)})`],
    cwd: process.cwd(),
    receive: json => received.push(json),
    onUnreadable: reason => unreadable.push(reason.message),
    onLost() {},
    log() {},
    onSettingsChanged() {}
  });
  await link.close();
  return {
    received,
    unreadable
  };
}

test("a message whose code holds U+2028 or U+2029 comes whole", async () => {
  const message = {
    type: "module",
    code: 'const s = "a\u2028b\u2029c";'
  };
  const { received, unreadable } = await run(`${JSON.stringify(message)}\n`);
  assert.deepEqual(received, [message]);
  assert.deepEqual(unreadable, []);
});

test("a message that is no JSON is reported, and the next one still comes", async () => {
  const { received, unreadable } = await run('{"type":\n{"type":"start"}\n');
  assert.deepEqual(received, [{ type: "start" }]);
  assert.equal(unreadable.length, 1);
  assert.match(unreadable[0] ?? "", /^Unreadable message of vscode-hot: /u);
});
