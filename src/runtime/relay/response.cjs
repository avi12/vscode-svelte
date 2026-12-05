// @ts-check
// One relayed request seen from the code that asked: a standard `Response` whose body is pulled from the relay
"use strict";
const { OnAbort, RelayCommand, RelayEvent } = require("./protocol.cjs");

/** Statuses a `Response` may have no body with. */
const NULL_BODY_STATUSES = new Set([101, 103, 204, 205, 304]);
const HEAD_METHOD = "HEAD";
const RESPONSE_TYPE = "basic";

/** @typedef {import("./protocol.cjs").HeadEvent} HeadEvent */

/**
 * @typedef {object} ExchangeParts
 * @property {import("./connection.cjs").Connection} connection The relay that has the request.
 * @property {number} id The request's number.
 * @property {Request} request As asked, with its signal.
 * @property {() => boolean} isRetired Whether the code that asked has been swapped out.
 */

/**
 * A response as `fetch` returns one, with what a constructed `Response` cannot be told.
 * @param {{ response: Response, url: string, redirected: boolean }} parts
 * @returns {Response}
 */
function describeResponse({ response, url, redirected }) {
  const clone = response.clone.bind(response);
  return Object.defineProperties(response, {
    url: {
      value: url
    },
    redirected: {
      value: redirected
    },
    type: {
      value: RESPONSE_TYPE
    },
    clone: {
      value: () =>
        describeResponse({
          response: clone(),
          url,
          redirected
        })
    }
  });
}

/**
 * Takes the answers to a request that was sent; resolves with the response once its head arrives.
 * @param {ExchangeParts} parts
 * @returns {Promise<Response>}
 */
function receiveResponse({ connection, id, request, isRetired }) {
  /** @type {PromiseWithResolvers<Response>} */
  const head = Promise.withResolvers();
  /** @type {Buffer[]} */
  const chunks = [];
  /** @type {ReadableByteStreamController | undefined} */
  let body;
  /** @type {(() => void) | undefined} */
  let wake;
  let isEnded = false;
  let isBodyless = false;
  let isOver = false;
  /** @type {unknown} */
  let failure;
  const { signal } = request;

  /** The last word of this request: nothing more is asked or taken. @param {{ command: string, fields?: object }} last */
  function settle({ command, fields }) {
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

  /** @param {unknown} reason */
  function fail(reason) {
    failure = reason;
    head.reject(reason);
    body?.error(reason);
    wake?.();
  }

  function abort() {
    leave();
    fail(signal.reason);
  }

  async function pull(/** @type {ReadableByteStreamController} */ controller) {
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

  /** @param {HeadEvent} answer */
  function respond({ status, statusText, url, redirected, headers }) {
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
    try {
      const response = new Response(stream, {
        status,
        statusText,
        headers
      });
      head.resolve(
        describeResponse({
          response,
          url,
          redirected
        })
      );
    } catch (error) {
      leave();
      fail(error);
    }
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
          fail(new TypeError("fetch failed", { cause: new Error(answer.message) }));
      }
    }
  });
  return head.promise;
}

module.exports = { receiveResponse };
