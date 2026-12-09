// Each way a relayed request fails answers with its typed reason, not a bare throw between modules
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import * as z from "zod/mini";

import { attempt, attemptAsync, fail, ok, RelayFailure } from "#runtime/relay/failure.ts";
import { createAnswerSchema, FailureReason, RelayEvent } from "#runtime/relay/protocol.ts";
import { receiveResponse } from "#runtime/relay/response.ts";

type Listener = Parameters<Parameters<typeof receiveResponse>[0]["connection"]["listen"]>[0]["listener"];

/** A connection whose pipe is open or closed, and whose answers the test speaks. */
function fakeConnection({ isOpen }: { isOpen: boolean }) {
  const listeners = new Map<number, Listener>();
  const sent: unknown[] = [];
  return {
    program: "fake",
    isIdle: () => listeners.size === 0,
    close: () => Promise.resolve(),
    sent,
    listeners,
    listen: ({ id, listener }: { id: number; listener: Listener }) => {
      listeners.set(id, listener);
    },
    forget: (id: number) => {
      listeners.delete(id);
    },
    send(message: unknown) {
      sent.push(message);
      return isOpen
        ? ok(undefined)
        : fail({
            reason: RelayFailure.PIPE_CLOSED,
            message: "closed"
          });
    }
  };
}

/** The reason a rejection of `fetch` carries. */
function reasonOf(error: unknown) {
  return Object(Object(error).cause).reason;
}

function exchange({ connection, signal }: { connection: ReturnType<typeof fakeConnection>; signal?: AbortSignal }) {
  const init = signal
    ? {
        signal
      }
    : {};
  return receiveResponse({
    connection,
    id: 1,
    request: new Request("http://localhost/", init),
    isRetired: () => false,
    fields: {
      id: 1
    }
  });
}

describe("relay failures", () => {
  it("a failing upstream rejects with the upstream reason", async () => {
    const connection = fakeConnection({ isOpen: true });
    const response = exchange({ connection });
    connection.listeners.get(1)?.({
      type: RelayEvent.ERROR,
      id: 1,
      message: "connection refused"
    });
    await assert.rejects(response, error => reasonOf(error) === RelayFailure.UPSTREAM);
  });

  it("each wire reason becomes the same typed reason, and none still means upstream", async () => {
    const answers = createAnswerSchema(z);
    for (const reason of Object.values(FailureReason)) {
      const connection = fakeConnection({ isOpen: true });
      const response = exchange({ connection });
      connection.listeners.get(1)?.(answers.parse(`{"error":{"id":1,"message":"m","reason":"${reason}"}}`));
      await assert.rejects(response, error => reasonOf(error) === reason);
    }

    const connection = fakeConnection({ isOpen: true });
    const response = exchange({ connection });
    connection.listeners.get(1)?.(answers.parse('{"error":{"id":1,"message":"m"}}'));
    await assert.rejects(response, error => reasonOf(error) === RelayFailure.UPSTREAM);
  });

  it("the typed reasons of the wire are the ones RelayFailure names", () => {
    for (const reason of Object.values(FailureReason)) {
      assert.ok(Object.values(RelayFailure).includes(reason), reason);
    }
  });

  it("a connection that was lost rejects with the reason it was lost for", async () => {
    const connection = fakeConnection({ isOpen: true });
    const response = exchange({ connection });
    connection.listeners.get(1)?.({
      type: RelayEvent.ERROR,
      id: 1,
      message: "vscode-relay stopped",
      reason: RelayFailure.PIPE_CLOSED
    });
    await assert.rejects(response, error => reasonOf(error) === RelayFailure.PIPE_CLOSED);
  });

  it("a closed pipe rejects the request with the pipe-closed reason and forgets it", async () => {
    const connection = fakeConnection({ isOpen: false });
    await assert.rejects(exchange({ connection }), error => reasonOf(error) === RelayFailure.PIPE_CLOSED);
    assert.equal(connection.listeners.size, 0);
  });

  it("an aborted request rejects with the signal's reason and tells the relay to abort", async () => {
    const connection = fakeConnection({ isOpen: true });
    const controller = new AbortController();
    const response = exchange({
      connection,
      signal: controller.signal
    });
    controller.abort(new Error("stop"));
    await assert.rejects(response, /stop/u);
    assert.equal(connection.sent.length, 2);
  });

  it("attempt and attemptAsync answer a throw and a rejection as typed failures", async () => {
    const thrown = attempt({
      run() {
        throw new Error("boom\nsecond line");
      },
      reason: RelayFailure.UNREADABLE_ANSWER
    });
    assert.deepEqual(thrown.ok ? undefined : [thrown.error.reason, thrown.error.message], [
      RelayFailure.UNREADABLE_ANSWER,
      "boom"
    ]);
    const rejected = await attemptAsync({
      run: () => Promise.reject(new Error("no")),
      reason: RelayFailure.HANDLER_FAILED
    });
    assert.equal(rejected.ok ? undefined : rejected.error.reason, RelayFailure.HANDLER_FAILED);
  });
});
