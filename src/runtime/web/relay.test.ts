import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate as settled } from "node:timers/promises";

import { createGenerationClock } from "#runtime/relay/generation-clock.cjs";
import { createWebRelay } from "#runtime/web/relay.cjs";

const URL_ASKED = "https://example.test/data";
const SCOPE = "status";

function setUp() {
  const gate = Promise.withResolvers<Response>();
  const sent: Request[] = [];
  const clock = createGenerationClock();
  const relay = createWebRelay({
    clock,
    currentScope: () => SCOPE,
    send(request) {
      sent.push(request);
      return gate.promise;
    }
  });
  function askingAs(generation: number) {
    return relay.fetchAs({
      scope: SCOPE,
      generation
    });
  }
  return {
    gate,
    sent,
    clock,
    askingAs
  };
}

test("a later generation is handed a POST in flight, though the retired one aborts it", async () => {
  const { gate, sent, clock, askingAs } = setUp();
  const aborter = new AbortController();
  const first = askingAs(1)(URL_ASKED, {
    method: "POST",
    body: "payload",
    signal: aborter.signal
  });
  await settled();
  clock.retire({
    scope: SCOPE,
    generation: 2
  });
  aborter.abort();
  await assert.rejects(first);
  const second = askingAs(2)(URL_ASKED, {
    method: "POST",
    body: "payload"
  });
  await settled();
  gate.resolve(new Response("answer"));
  assert.equal(await (await second).text(), "answer");
  assert.equal(sent.length, 1);
  assert.equal(sent[0]?.signal.aborted, false);
});

test("the running generation's abort cancels, and another body is another request", async () => {
  const { sent, askingAs } = setUp();
  const aborter = new AbortController();
  const first = askingAs(1)(URL_ASKED, {
    method: "POST",
    body: "one",
    signal: aborter.signal
  });
  void askingAs(2)(URL_ASKED, {
    method: "POST",
    body: "two"
  });
  await settled();
  aborter.abort();
  await assert.rejects(first);
  assert.equal(sent.length, 2);
  assert.equal(sent.find(request => request.signal.aborted) !== undefined, true);
});
