import assert from "node:assert/strict";
import { test } from "node:test";

import { Binary, ensureServerBinary } from "#shared/native/native-binary.ts";

import { createConnection } from "./connection.ts";
import { RelayFailure } from "./failure.ts";
import { ProxyRoute, RelayCommand } from "./protocol.ts";
import type { Answer } from "./protocol.ts";

const REQUEST_ID = 1;

test("an answer that cannot be read fails the requests that wait, instead of leaving them to wait", async () => {
  const connection = createConnection({
    program: ensureServerBinary({ name: Binary.RELAY }),
    schema: {
      parse() {
        throw new Error("no JSON");
      }
    },
    log() {},
    onLost() {}
  });
  const answered = new Promise<Answer>(resolve => {
    connection.listen({
      id: REQUEST_ID,
      listener: resolve
    });
  });
  // Nothing listens at the port, so the relay answers at once
  connection.send({
    command: RelayCommand.REQUEST,
    fields: {
      id: REQUEST_ID,
      url: "http://127.0.0.1:1/",
      method: "GET",
      headers: [],
      redirect: "follow",
      route: ProxyRoute.DIRECT
    }
  });
  const answer = await answered;
  assert.ok("reason" in answer);
  assert.equal(answer.reason, RelayFailure.UNREADABLE_ANSWER);
  assert.ok(connection.isIdle());
  await connection.close();
});
