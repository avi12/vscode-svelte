// @ts-check
// `fetch` for the host modules of a web worker. It lives outside every runner and generation, so a swap neither cancels
// nor resends a request in flight: a later generation of the same entrypoint that asks the same one is handed it
"use strict";
const { retiredUnlessPending } = require("../live/invocations.cjs");

/** The largest request body compared; a request with a larger one, or with a stream, is its caller's alone. */
const MAX_REQUEST_BYTES = 8 * 1024 * 1024;
/** How long a response that only a retired generation waited for is held for a later one. */
const HELD_MILLISECONDS = 60_000;
/** The headers that tell who asks, which count whatever key a caller names. */
const CREDENTIAL_HEADERS = new Set(["authorization", "cookie"]);
/** What stands for a multipart body's boundary, which is random each time. */
const BOUNDARY_PLACEHOLDER = "boundary";
const BOUNDARY = /boundary=([^;]+)/u;

/** @typedef {import("../relay/generation-clock.cjs").Tag} Tag */
/** @typedef {RequestInit & { identity?: unknown }} Init */
/** @typedef {{ generation: number, response: Promise<Response>, controller: AbortController }} Held */
/**
 * @typedef {object} WebRelayParts
 * @property {import("../relay/generation-clock.cjs").GenerationClock} clock Tells the generations apart.
 * @property {() => string | undefined} currentScope The entrypoint the running code serves.
 * @property {(request: Request) => Promise<Response>} [send] What sends a request.
 */

/** Whether the arguments hold all of the body: a stream is read once. @param {{ input: RequestInfo | URL, init: Init }} parts */
function isReplayable({ input, init }) {
  const body = Object(init?.body);
  const isStream = Symbol.asyncIterator in body || body instanceof ReadableStream;
  const isRequestBody = input instanceof Request && input.body !== null && init?.body === undefined;
  return !isStream && !isRequestBody;
}

/** What makes two requests the same one; none for a body too large to compare. */
async function identityOf(/** @type {{ request: Request, tag: Tag, identity: unknown }} */ { request, tag, identity }) {
  const body = await request.clone().arrayBuffer();
  if (body.byteLength > MAX_REQUEST_BYTES) {
    return undefined;
  }

  const boundary = BOUNDARY.exec(request.headers.get("content-type") ?? "")?.[1];
  /** @param {string} text */
  function stable(text) {
    return boundary === undefined ? text : text.replaceAll(boundary, BOUNDARY_PLACEHOLDER);
  }
  const headers = [...request.headers].map(([name, value]) => [name, stable(value)]);
  if (identity !== undefined) {
    const credentials = headers.filter(([name]) => CREDENTIAL_HEADERS.has(String(name)));
    return JSON.stringify([tag.scope, request.method, new URL(request.url).origin, identity, credentials]);
  }

  // One byte per character, so no byte is lost to decoding
  const text = Array.from(new Uint8Array(body), byte => String.fromCharCode(byte)).join("");
  return JSON.stringify([tag.scope, request.method, request.url, headers, stable(text)]);
}

/** @param {WebRelayParts} parts */
function createWebRelay({ clock, currentScope, send = request => globalThis.fetch(request) }) {
  /** @type {Map<string, Held>} */
  const inFlight = new Map();

  /** The request to hand over, else a new one. @param {{ key: string, request: Request, tag: Tag }} parts */
  function heldFor({ key, request, tag }) {
    const known = inFlight.get(key);
    // Only a later generation takes over: the same one asking twice means two requests
    if (known && known.generation < tag.generation) {
      known.generation = tag.generation;
      return known;
    }

    const controller = new AbortController();
    const held = {
      generation: tag.generation,
      response: send(new Request(request, { signal: controller.signal })),
      controller
    };
    inFlight.set(key, held);
    return held;
  }

  /** @param {{ key: string, held: Held }} parts */
  function forget({ key, held }) {
    if (inFlight.get(key) === held) {
      inFlight.delete(key);
    }
  }

  /** One caller's view of a held request. @param {{ key: string, held: Held, tag: Tag, signal: AbortSignal }} parts */
  function answer({ key, held, tag, signal }) {
    const isRetired = retiredUnlessPending(() => clock.isRetired(tag));
    return new Promise((/** @type {(response: Response) => void} */ resolve, reject) => {
      function abort() {
        // A retired generation's abort leaves the request to the next one
        if (!isRetired()) {
          forget({
            key,
            held
          });
          held.controller.abort(signal.reason);
        }

        reject(signal.reason);
      }
      signal.addEventListener("abort", abort, { once: true });
      held.response.then(
        response => {
          signal.removeEventListener("abort", abort);

          if (!isRetired()) {
            forget({
              key,
              held
            });
          } else {
            setTimeout(() => {
              forget({
                key,
                held
              });
            }, HELD_MILLISECONDS);
          }

          // Kept whole for a later generation, while this caller reads its own copy
          resolve(response.clone());
        },
        error => {
          forget({
            key,
            held
          });
          reject(error);
        }
      );
    });
  }

  /** @param {{ input: RequestInfo | URL, init: Init | undefined, tag: Tag }} parts */
  async function relayed({ input, init, tag }) {
    const isWhole = isReplayable({
      input,
      init: init ?? {}
    });
    if (!isWhole) {
      return globalThis.fetch(input, init);
    }

    const request = new Request(input, init);
    request.signal.throwIfAborted();
    const key = await identityOf({
      request,
      tag,
      identity: init?.identity
    });
    if (key === undefined) {
      return send(request);
    }

    request.signal.throwIfAborted();
    return answer({
      key,
      held: heldFor({
        key,
        request,
        tag
      }),
      tag,
      signal: request.signal
    });
  }

  /** `fetch` for requests tagged as `tag`. @param {Tag} tag @returns {typeof fetch} */
  function fetchAs(tag) {
    return (input, init) =>
      relayed({
        input,
        init,
        tag
      });
  }

  return {
    /** @type {typeof fetch} */
    fetch: (input, init) => fetchAs(clock.tagFor(currentScope()))(input, init),
    fetchAs
  };
}

module.exports = { createWebRelay };
