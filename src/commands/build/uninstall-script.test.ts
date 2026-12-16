import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

import { writeUninstallScript } from "./uninstall-script.ts";

const scratch = mkdtempSync(path.join(tmpdir(), "uninstall-script-"));
after(() => {
  rmSync(scratch, {
    recursive: true,
    force: true
  });
});

function extension({ name, scripts }: { name: string; scripts: Record<string, string> }) {
  const root = path.join(scratch, name);
  mkdirSync(root, { recursive: true });
  writeFileSync(path.join(root, "package.json"), JSON.stringify({ scripts }));
  return root;
}

test("writes the script only for an extension that runs it as vscode:uninstall", () => {
  const asked = extension({
    name: "asked",
    scripts: {
       "vscode:uninstall": "node ./out/uninstall-url.cjs" 
    }
  });
  const file = writeUninstallScript(asked);
  assert.ok(file !== undefined && existsSync(file));
  const other = extension({
    name: "other",
    scripts: {
       build: "x" 
    }
  });
  assert.equal(writeUninstallScript(other), undefined);
  assert.equal(existsSync(path.join(other, "out")), false);
});
