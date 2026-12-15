import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

import { sandboxProfile, startSandbox } from "./sandbox.ts";

const root = mkdtempSync(path.join(tmpdir(), "sandbox-"));
after(() => {
  rmSync(root, {
    recursive: true,
    force: true
  });
});

test("starts a VS Code that keeps to the extension's sandbox, and stops only that process", async () => {
  const started: {
    program: string;
    args: string[];
    env: Record<string, string | undefined>;
  }[] = [];
  let killed = 0;
  const sandbox = await startSandbox({
    root,
    download: () => Promise.resolve("/vscode/Code"),
    start(program, args, options) {
      started.push({
        program,
        args,
        env: options.env
      });
      return {
        pid: 4242,
        unref() {},
        kill() {
          killed++;
        }
      };
    }
  });
  const profile = sandboxProfile(root);
  assert.equal(sandbox.extensionsDir, path.join(profile, "extensions"));
  assert.equal(sandbox.pid, 4242);
  assert.ok(existsSync(path.join(profile, "user-data")));
  const [run] = started;
  assert.equal(run?.program, "/vscode/Code");
  assert.ok(run?.args.includes(`--user-data-dir=${path.join(profile, "user-data")}`));
  assert.ok(run?.args.includes(`--extensions-dir=${path.join(profile, "extensions")}`));
  assert.equal(run?.args.at(-1), root);
  assert.equal(run?.env["VSCODE_PORTABLE"], profile);
  sandbox.stop();
  assert.equal(killed, 1);
});
