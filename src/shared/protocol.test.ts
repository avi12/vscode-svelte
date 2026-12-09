import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  BUNDLE_TASK_SCRIPT,
  CLI_SCRIPT,
  DEV_TASK_SCRIPT,
  FRAMEWORK_FOLDER_ENV,
  NODE_ENV,
  WEB_BRIDGE_COMMAND
} from "#shared/protocol.ts";

const NAMES = fileURLToPath(new URL("../../tooling/contract/names.json", import.meta.url));

test("the names both sides need are the ones in the shared list", () => {
  const names: unknown = JSON.parse(readFileSync(NAMES, "utf8"));
  assert.deepEqual(names, {
    devTaskScript: DEV_TASK_SCRIPT,
    bundleTaskScript: BUNDLE_TASK_SCRIPT,
    cliScript: CLI_SCRIPT,
    webBridgeCommand: WEB_BRIDGE_COMMAND,
    nodeEnv: NODE_ENV,
    folderEnv: FRAMEWORK_FOLDER_ENV
  });
});
