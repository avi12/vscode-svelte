import assert from "node:assert/strict";
import test from "node:test";

import { createWritable } from "#web/standard/file-handles.ts";

test("writes not awaited apply in the order asked for, and close commits all of them", async () => {
  let committed = "";
  const writable = await createWritable({
    initial: new Uint8Array(),
    async commit(data) {
      committed = new TextDecoder().decode(data);
    }
  });

  // A blob's bytes are read more slowly than a seek applies
  await Promise.all([writable.write(new Blob(["hello"])), writable.seek(1), writable.write("a"), writable.close()]);

  assert.equal(committed, "hallo");
});
