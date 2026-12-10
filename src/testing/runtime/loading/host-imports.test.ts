import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { setTimeout } from "node:timers/promises";

import type * as loaderModule from "#runtime/loader.ts";
import { ensureServerBinary } from "#shared/native/native-binary.ts";
import { ENTRYPOINTS_FOLDER, PAGE_ENTRY, RUNTIME_FOLDER } from "#shared/protocol.ts";
import { HOST_VITE_FOLDER } from "#shared/vite/own-vite.ts";
// What a host module may import besides scripts, through the loader and the real server
import { fakeOf } from "#testing/runtime/fake-of.ts";
import { createFixture, ORIGIN_GLOBAL, STATE_GLOBAL } from "#testing/runtime/loader-fixture.ts";

const SEEN_GLOBAL = "hostImportsSeen";
const WAIT_MILLISECONDS = 20_000;
const POLL_MILLISECONDS = 25;
const globals: Record<string, unknown> = globalThis;

async function seen(expected: string) {
  const deadline = performance.now() + WAIT_MILLISECONDS;
  while (globals[SEEN_GLOBAL] !== expected) {
    assert.ok(performance.now() < deadline, `saw ${String(globals[SEEN_GLOBAL])}, not ${expected}`);
    await setTimeout(POLL_MILLISECONDS);
  }
}

function entrypoint(specifier: string) {
  return `import value from "${specifier}";
export default { kind: "extension", activate() { Reflect.set(globalThis, "${SEEN_GLOBAL}", value as string); } };
`;
}

function dataUrl(content: string) {
  return `data:image/svg+xml;base64,${Buffer.from(content).toString("base64")}`;
}

describe("host imports", () => {
  const fixture = createFixture();
  const icon = fixture.source("icon.svg");
  const entry = path.join(fixture.folder, ENTRYPOINTS_FOLDER, "icons.tsx");
  const context = {
    extensionPath: fixture.folder,
    subscriptions: new Array<{ dispose(): void }>()
  };
  const { createLoader }: typeof loaderModule = createRequire(import.meta.url)(
    path.join(fixture.folder, RUNTIME_FOLDER, "loader.cjs")
  );
  let extension: ReturnType<typeof createLoader>;

  before(async () => {
    globals[STATE_GLOBAL] = {
      events: [],
      evaluations: {
        entry: 0,
        leaf: 0,
        other: 0,
        unused: 0
      },
      output: {},
      commands: {}
    };
    writeFileSync(icon, "<svg/>");
    writeFileSync(entry, entrypoint("../lib/icon.svg"));
    extension = createLoader({
      root: fixture.folder,
      packageFolder: HOST_VITE_FOLDER,
      rootAlias: true,
      entrypointsFolder: ENTRYPOINTS_FOLDER,
      pageEntry: PAGE_ENTRY,
      swapMessage: "Swapped",
      originGlobal: ORIGIN_GLOBAL,
      origin: "http://localhost:5173",
      serverBinary: ensureServerBinary()
    });
    await extension.activate(fakeOf(context));
  });

  after(async () => {
    await extension.deactivate();
    rmSync(fixture.folder, {
      recursive: true,
      force: true
    });
  });

  it("runs a .tsx entrypoint, whose asset import is the asset's path", async () => {
    await seen(icon.replaceAll("\\", "/"));
  });

  it("takes a first ?inline import in without a reload, and swaps it after", async () => {
    writeFileSync(entry, entrypoint("../lib/icon.svg?inline"));
    await seen(dataUrl("<svg/>"));
    writeFileSync(icon, "<svg><g/></svg>");
    await seen(dataUrl("<svg><g/></svg>"));
  });

  // Node strips no types under `node_modules`, so the server serves what a dependency ships as TypeScript
  it("runs an installed package's TypeScript, and swaps an edit of it", async () => {
    const folder = path.join(fixture.folder, "node_modules", "typed");
    const source = path.join(folder, "index.ts");
    mkdirSync(folder, { recursive: true });
    writeFileSync(path.join(folder, "package.json"), JSON.stringify({ exports: "./index.ts" }));
    writeFileSync(source, `export default "one" as string;`);
    writeFileSync(entry, entrypoint("typed"));
    await seen("one");
    writeFileSync(source, `export default "two" as string;`);
    await seen("two");
  });
});
