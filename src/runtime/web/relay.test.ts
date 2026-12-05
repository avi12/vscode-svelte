import assert from "node:assert/strict";
import { test } from "node:test";

import { createGenerationClock } from "#runtime/relay/generation-clock.cjs";
import { createWebRelay } from "#runtime/web/relay.cjs";

test("a later generation is handed the request in flight, which is sent once", async () => {
  const gate = Promise.withResolvers<Response>();
  let sent = 0;
  const relay = createWebRelay({
    clock: createGenerationClock(),
    currentScope: () => "status",
    send() {
      sent += 1;
      return gate.promise;
    }
  });
  const url = "https://example.test/data";
  const first = relay.fetchAs({
    scope: "status",
    generation: 1
  })(url);
  const second = relay.fetchAs({
    scope: "status",
    generation: 2
  })(url);
  gate.resolve(new Response("answer"));
  const answers = await Promise.all([first, second]);
  assert.deepEqual(await Promise.all(answers.map(answer => answer.text())), ["answer", "answer"]);
  assert.equal(sent, 1);
});
