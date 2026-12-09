import assert from "node:assert/strict";
import { test } from "node:test";

import * as hotContext from "./hot-context.ts";

test("tells the server what a module accepts, and hands the new version to its callbacks", async () => {
  const accepted: unknown[] = [];
  const seen: unknown[] = [];
  const hot = hotContext.createHotContexts({
    accepts: found => accepted.push(found),
    invalidate() {},
    send() {}
  });
  const first = Object(hot.contextOf("a"));
  first.accept((module: unknown) => seen.push(module));
  first.accept("b", (module: unknown) => seen.push(module));
  first.dispose((data: { count?: number }) => {
    data.count = 1;
  });
  first.on("said", (payload: unknown) => seen.push(payload));
  hot.emit({
    event: "said",
    data: "hi"
  });
  const [own] = hot.callbacksOf({
    id: "a",
    acceptedBy: "a"
  });
  const [dependency] = hot.callbacksOf({
    id: "b",
    acceptedBy: "a"
  });
  await hot.dispose("a");
  own?.("new a");
  dependency?.("new b");
  assert.deepEqual(accepted, [
    {
      id: "a",
      dependency: null
    },
    {
      id: "a",
      dependency: "b"
    }
  ]);
  assert.deepEqual(seen, ["hi", "new a", "new b"]);
  assert.deepEqual(Object(hot.contextOf("a")).data, { count: 1 });
});
