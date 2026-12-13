import assert from "node:assert/strict";
import path from "node:path";
import { describe, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import { createFileDependencies } from "#runtime/entrypoints/previews/file-dependencies.ts";

const WAIT_MS = 250;

function fixture() {
  const listeners = new Map<string, (file: string) => void>();
  const sizes = new Map<string, number | undefined>();
  const changed: string[][] = [];
  const dependencies = createFileDependencies<{ name: string }>({
    ports: {
      watch(folder, listener) {
        listeners.set(folder, listener);
        return { dispose: () => listeners.delete(folder) };
      },
      sizeOf: async file => (sizes.has(file) ? sizes.get(file) : 10)
    },
    onChanged: documents => changed.push([...documents].map(({ name }) => name))
  });
  return {
    dependencies,
    listeners,
    sizes,
    changed
  };
}

const DOC_A = { name: "a" };
const DOC_B = { name: "b" };

describe("the files previews were made of", () => {
  it("draws only the documents that depend on a changed file, once for a burst", async () => {
    const { dependencies, listeners, changed } = fixture();
    dependencies.set({
      document: DOC_A,
      files: ["/w/pics/one.png"]
    });
    dependencies.set({
      document: DOC_B,
      files: ["/w/pics/two.png", "/w/clips/c.mp4"]
    });
    assert.equal(listeners.size, 2);
    const heard = [...listeners.values()][0];
    heard?.("/w/pics/one.png");
    heard?.("/w/pics/one.png");
    heard?.("/w/pics/one.png");

    await sleep(WAIT_MS);
    assert.deepEqual(changed, [["a"]]);
    dependencies.close();
  });

  it("keeps the picture while a file is still empty, and draws when it fills or goes", async () => {
    const { dependencies, listeners, sizes, changed } = fixture();
    dependencies.set({
      document: DOC_A,
      files: ["/w/pics/one.png"]
    });
    const heard = [...listeners.values()][0];
    sizes.set(path.resolve("/w/pics/one.png").toLowerCase(), 0);
    heard?.("/w/pics/one.png");
    await sleep(WAIT_MS);
    assert.deepEqual(changed, []);
    sizes.clear();
    sizes.set(path.resolve("/w/pics/one.png").toLowerCase(), undefined);
    heard?.("/w/pics/one.png");
    await sleep(WAIT_MS);
    assert.deepEqual(changed, [["a"]]);
    dependencies.close();
  });

  it("shares one watcher per folder and drops it when the editor closes", () => {
    const { dependencies, listeners } = fixture();
    dependencies.set({
      document: DOC_A,
      files: ["/w/pics/one.png", "/w/pics/two.png"]
    });
    dependencies.set({
      document: DOC_B,
      files: ["/w/pics/two.png"]
    });
    assert.equal(listeners.size, 1);
    dependencies.retain(new Set([DOC_B]));
    assert.equal(listeners.size, 1);
    dependencies.retain(new Set());
    assert.equal(listeners.size, 0);
    assert.deepEqual(dependencies.size(), {
      folders: 0,
      files: 0
    });
  });
});
