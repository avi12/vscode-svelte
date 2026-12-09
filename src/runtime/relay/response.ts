// One relayed request seen from the code that asked: a standard `Response` whose body is pulled from the relay

import type { Connection } from "./connection.ts";
import { attempt, RelayFailure, toFetchError } from "./failure.ts";
import type { Failed } from "./failure.ts";
import { OnAbort, RelayCommand, RelayEvent } from "./protocol.ts";
import type { HeadEvent } from "./protocol.ts";

/** Statuses a `Response` may have no body with. */
const NULL_BODY_STATUSES = new Set([101, 103, 204, 205, 304]);
const HEAD_METHOD = "HEAD";
const RESPONSE_TYPE = "basic";

interface ExchangeParts {
  /** The relay that has the request. */
  connection: Connection;
  /** The request's number. */
  id: number;
  /** As asked, with its signal. */
  request: Request;
  /** Whether the code that asked has been swapped out. */
  isRetired: () => boolean;
  /** The `request` message, sent once its answers have somewhere to go. */
  fields: object;
}

/** A response as `fetch` returns one, with what a constructed `Response` cannot be told. */
function describeResponse({ response, url, isRedirected }: { response: Response; url: string; isRedirected: boolean }) {
  const clone = response.clone.bind(response);
  return Object.defineProperties(response, {
    url: {
      value: url
    },
    redirected: {
      value: isRedirected
    },
    type: {
      value: RESPONSE_TYPE
    },
    clone: {
      value: () =>
        describeResponse({
          response: clone(),
          url,
          isRedirected
        })
    }
  });
}

/** Takes the answers to a request that was sent; resolves with the response once its head arrives. */
export function receiveResponse({ connection, id, request, isRetired, fields }: ExchangeParts) {
  const head: PromiseWithResolvers<Response> = Promise.withResolvers();

  const chunks: Buffer[] = [];

  let body: ReadableByteStreamController | undefined;

  let wake: (() => void) | undefined;
  let isEnded = false;
  let isBodyless = false;
  let isOver = false;

  let failure: unknown;
  const { signal } = request;

  /** The last word of this request: nothing more is asked or taken. */
  function settle({ command, fields }: { command: string; fields?: object }) {
    if (isOver) {
      return;
    }

    isOver = true;
    signal.removeEventListener("abort", abort);
    connection.send({
      command,
      fields: {
        id,
        ...fields
      }
    });
    connection.forget(id);
  }

  /** Stops reading. A retired generation's request goes on, for the next one to take over. */
  function leave() {
    settle({
      command: RelayCommand.ABORT,
      fields: {
        upstream: isRetired() ? OnAbort.KEEP : OnAbort.CANCEL
      }
    });
  }

  /** The code has all of the response; a retired generation's reading does not count. */
  function consume() {
    if (isRetired()) {
      leave();
      return;
    }

    settle({ command: RelayCommand.DELIVERED });
  }

  function fail(reason: unknown) {
    failure = reason;
    head.reject(reason);
    body?.error(reason);
    wake?.();
  }

  /** The relay's or the pipe's failure, as the rejection `fetch` has. */
  function failWith(failed: Failed) {
    fail(toFetchError(failed));
  }

  /** The abort signal's own reason is what `fetch` rejects with. */
  function abort() {
    leave();
    fail(signal.reason);
  }

  async function pull(controller: ReadableByteStreamController) {
    while (chunks.length === 0 && !isEnded && failure === undefined) {
      await new Promise(resolve => {
        wake = () => resolve(undefined);
      });
    }
    const chunk = chunks.shift();
    if (chunk) {
      // A copy of its own, as enqueueing transfers the buffer
      controller.enqueue(new Uint8Array(chunk));

      if (!isOver) {
        connection.send({
          command: RelayCommand.PULL,
          fields: {
            id,
            bytes: chunk.byteLength
          }
        });
      }
    } else if (failure === undefined) {
      controller.close();
      controller.byobRequest?.respond(0);
      consume();
    }
  }

  function respond({ status, statusText, url, redirected, headers }: HeadEvent) {
    isBodyless = request.method === HEAD_METHOD || NULL_BODY_STATUSES.has(status);
    const stream = isBodyless
      ? null
      : new ReadableStream(
          {
            type: "bytes",
            start(controller) {
              body = controller;
            },
            pull,
            cancel: leave
          },
          { highWaterMark: 0 }
        );
    const built = attempt({
      run: () =>
        describeResponse({
          response: new Response(stream, {
            status,
            statusText,
            headers
          }),
          url,
          isRedirected: redirected
        }),
      reason: RelayFailure.UPSTREAM
    });
    if (!built.ok) {
      leave();
      fail(built.error.cause);
      return;
    }

    head.resolve(built.value);
  }

  signal.addEventListener("abort", abort, { once: true });
  connection.listen({
    id,
    listener(answer) {
      switch (answer.type) {
        case RelayEvent.HEAD:
          respond(answer);
          break;
        case RelayEvent.CHUNK:
          chunks.push(Buffer.from(answer.data, "base64"));
          wake?.();
          break;
        case RelayEvent.END:
          isEnded = true;
          wake?.();

          if (isBodyless) {
            consume();
          }

          break;
        default:
          isOver = true;
          signal.removeEventListener("abort", abort);
          connection.forget(id);
          failWith({
            reason: answer.reason ?? RelayFailure.UPSTREAM,
            message: answer.message
          });
      }
    }
  });
  const sent = connection.send({
    command: RelayCommand.REQUEST,
    fields
  });
  if (!sent.ok) {
    isOver = true;
    signal.removeEventListener("abort", abort);
    connection.forget(id);
    failWith(sent.error);
  }

  return head.promise;
}
