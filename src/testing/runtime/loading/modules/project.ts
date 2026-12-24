// A project of the test's own files, whose host modules the loader runs on the real server
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { after, before } from "node:test";

import type * as loaderModule from "#runtime/loader.ts";
import { ensureServerBinary } from "#shared/native/native-binary.ts";
import { ENTRYPOINTS_FOLDER, PAGE_ENTRY, RUNTIME_FOLDER } from "#shared/protocol.ts";
import { HOST_VITE_FOLDER } from "#shared/vite/own-vite.ts";
import { fakeOf } from "#testing/runtime/fake-of.ts";
import { createFixture, ORIGIN_GLOBAL, OUTPUT_CHANNEL_NAME, STATE_GLOBAL } from "#testing/runtime/loader-fixture.ts";

const globals: Record<string, unknown> = globalThis;

/** The files of a project, by their path in it. */
export type Files = Record<string, string>;

/**
 * Installs the runtime over a project with `files`, activated before the tests of the suite and removed after them.
 *
 * @example
 * const { write, output } = setUpProject({ "entrypoints/a.ts": "export default ..." });
 */
export function setUpProject(files: Files) {
  const { folder } = createFixture();
  const output: Record<string, string[]> = {};
  const { createLoader }: typeof loaderModule = createRequire(import.meta.url)(
    path.join(folder, RUNTIME_FOLDER, "loader.cjs")
  );
  let extension: ReturnType<typeof createLoader>;

  function write(changed: Files) {
    for (const [name, content] of Object.entries(changed)) {
      const file = path.join(folder, name);
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, content);
    }
  }

  before(async () => {
    globals[STATE_GLOBAL] = {
      events: [],
      evaluations: {
        entry: 0,
        leaf: 0,
        other: 0,
        unused: 0
      },
      output,
      commands: {}
    };
    write(files);
    extension = createLoader({
      root: folder,
      packageFolder: HOST_VITE_FOLDER,
      rootAlias: true,
      entrypointsFolder: ENTRYPOINTS_FOLDER,
      pageEntry: PAGE_ENTRY,
      swapMessage: "Swapped",
      originGlobal: ORIGIN_GLOBAL,
      origin: "http://localhost:5173",
      serverBinary: ensureServerBinary()
    });
    await extension.activate(
      fakeOf({
        extensionPath: folder,
        subscriptions: new Array<{ dispose(): void }>()
      })
    );
  });

  after(async () => {
    await extension.deactivate();
    rmSync(folder, {
      recursive: true,
      force: true
    });
    delete globals[STATE_GLOBAL];
  });

  return {
    folder,
    write,
    /** The lines of the extension's output channel. */
    output: () => output[OUTPUT_CHANNEL_NAME] ?? []
  };
}
