import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import * as z from "zod/mini";

import { ensureServerBinary } from "#shared/native/native-binary.ts";

import { MESSAGE, PROTOCOL_FLAG, PROTOCOL_VERSION } from "./protocol.ts";
import type { Zod } from "./protocol.ts";
import { createServerSession } from "./server-session.ts";

const PACKAGE_FOLDER = fileURLToPath(new URL("../../../../", import.meta.url));

/** The zod of a session that cannot read the messages of one kind. */
function zodThatFailsAt(type: string) {
  /** Asks for a property that no message has, in the shape of the kind. */
  function object(...[shape, params]: Parameters<Zod["object"]>) {
    const kind: unknown = Object(shape)["type"];
    const isBroken = kind instanceof z.ZodMiniLiteral && kind.safeParse(type).success;
    return z.object(isBroken ? Object.assign({ missing: z.string() }, shape) : shape, params);
  }
  return {
    ...z,
    object: Object.assign(object, z.object)
  };
}

for (const type of [MESSAGE.START, MESSAGE.MODULE]) {
  test(`a session whose "${type}" message cannot be read fails to start, instead of waiting forever`, async context => {
    const root = realpathSync.native(mkdtempSync(path.join(tmpdir(), "vscode-svelte-session-")));
    context.after(() =>
      rmSync(root, {
        recursive: true,
        force: true
      })
    );
    const entry = path.join(root, "entry.ts");
    writeFileSync(entry, "export {};\n");
    const started = Promise.withResolvers<void>();
    const session = createServerSession({
      binary: ensureServerBinary(),
      args: [PROTOCOL_FLAG, String(PROTOCOL_VERSION), "--root", root, "--entry", entry],
      root,
      packageFolder: PACKAGE_FOLDER,
      z: zodThatFailsAt(type),
      plugins: undefined,
      log() {},
      async onStart(id) {
        await session.fetchCode(id);
        started.resolve();
      },
      onCommand: () => Promise.resolve(),
      onSettingsChanged() {},
      onLost: started.reject
    });
    await assert.rejects(started.promise, /^Error: Unreadable message of vscode-hot: /u);
    await session.close();
  });
}
