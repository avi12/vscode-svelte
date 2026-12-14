import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";

import type * as digests from "#runtime/native/plugins/compile-parts/file-io.ts";
import type * as limit from "#runtime/shared/map-limit.ts";

const load = createRequire(import.meta.url);
const { mapLimit }: typeof limit = load("#runtime/shared/map-limit.ts");
const { digestOf }: typeof digests = load("#runtime/native/plugins/compile-parts/file-io.ts");

/** More files than the 8192 handles a Windows process may hold open at once. */
const MORE_THAN_THE_HANDLES = 9000;
const LIMIT = 8;

describe("mapLimit", () => {
  it("never has more than the limit in flight, and keeps the order", async () => {
    let flying = 0;
    let most = 0;
    const results = await mapLimit({
      items: Array.from({ length: 100 }, (_, index) => index),
      limit: LIMIT,
      async run(item) {
        flying++;
        most = Math.max(most, flying);
        await new Promise(resolve => setImmediate(resolve));
        flying--;
        return item * 2;
      }
    });
    assert.equal(most, LIMIT);
    assert.deepEqual(
      results,
      Array.from({ length: 100 }, (_, index) => index * 2)
    );
  });

  it("digests a folder of more files than a process may hold open", async () => {
    const folder = await mkdtemp(path.join(tmpdir(), "map-limit-"));
    try {
      const files = Array.from({ length: MORE_THAN_THE_HANDLES }, (_, index) => path.join(folder, `${index}.txt`));
      await mapLimit({
        items: files,
        run: file => writeFile(file, path.basename(file))
      });
      const digested = await mapLimit({
        items: files,
        run: digestOf
      });
      assert.equal(new Set(digested).size, MORE_THAN_THE_HANDLES);
    } finally {
      await rm(folder, {
        recursive: true,
        force: true
      });
    }
  });
});
