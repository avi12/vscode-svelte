// `fetch` for the host modules of a web worker. Its requests live in the store, outside every runner and generation, so
// a swap neither cancels nor resends one in flight: a later generation of the same entrypoint that asks the same one is
// handed it. What the host modules hold are stand-ins, so a new version of this module serves them as they run

import { retiredUnlessPending } from "#runtime/live/operations/invocations.ts";
import type { Tag } from "#runtime/relay/generation-clock.ts";
import type { GenerationClock } from "#runtime/relay/generation-clock.ts";
import { createStore } from "#runtime/swap/kernel.ts";
import type { Store } from "#runtime/swap/kernel.ts";

declare module "#runtime/swap/kept-states.ts" {
  interface KeptStates {
    "webRelay.inFlight": Map<string, Held>;
  }
}

/** The largest request body compared; a request with a larger one, or with a stream, is its caller's alone. */
const MAX_REQUEST_BYTES = 8 * 1024 * 1024;
/** How long a response that only a retired generation waited for is held for a later one. */
const HELD_MILLISECONDS = 60_000;
/** The headers that tell who asks, which count whatever key a caller names. */
const CREDENTIAL_HEADERS = new Set(["authorization", "cookie"]);
/** What stands for a multipart body's boundary, which is random each time. */
const BOUNDARY_PLACEHOLDER = "boundary";
const BOUNDARY = /boundary=([^;]+)/u;

type Init = RequestInit & { identity?: unknown };
interface Held {
  generation: number;
  response: Promise<Response>;
  controller: AbortController;
}
interface WebRelayParts {
  /** Tells the generations apart. */
  clock: GenerationClock;
  /** The entrypoint the running code serves. */
  currentScope: () => string | undefined;
  /** What sends a request. */
  send?: (request: Request) => Promise<Response>;
  /** Keeps the requests in flight over a swap. */
  store?: Store;
}

/** Whether the arguments hold all of the body: a stream is read once. */
function isReplayable({ input, init }: { input: RequestInfo | URL; init: Init }) {
  const body = Object(init?.body);
  const isStream = Symbol.asyncIterator in body || body instanceof ReadableStream;
  const isRequestBody = input instanceof Request && input.body !== null && init?.body === undefined;
  return !isStream && !isRequestBody;
}

/** What makes two requests the same one; none for a body too large to compare. */
async function identityOf({ request, tag, identity }: { request: Request; tag: Tag; identity: unknown }) {
  const body = await request.clone().arrayBuffer();
  if (body.byteLength > MAX_REQUEST_BYTES) {
    return undefined;
  }

  const boundary = BOUNDARY.exec(request.headers.get("content-type") ?? "")?.[1];

  function stable(text: string) {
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

/** Sends an extension's requests in the web host, tagged with the generation that made them. */
export function createWebRelay({
  clock,
  currentScope,
  send = request => globalThis.fetch(request),
  store = createStore()
}: WebRelayParts) {
  const inFlight = store.state({
    name: "webRelay.inFlight",
    create: () => new Map<string, Held>()
  });

  /** The request to hand over, else a new one. */
  function heldFor({ key, request, tag }: { key: string; request: Request; tag: Tag }) {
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

  function forget({ key, held }: { key: string; held: Held }) {
    if (inFlight.get(key) === held) {
      inFlight.delete(key);
    }
  }

  /** One caller's view of a held request. */
  function answer({ key, held, tag, signal }: { key: string; held: Held; tag: Tag; signal: AbortSignal }) {
    const isRetired = retiredUnlessPending(() => clock.isRetired(tag));
    return new Promise((resolve: (response: Response) => void, reject) => {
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

  async function relayed({ input, init, tag }: { input: RequestInfo | URL; init: Init | undefined; tag: Tag }) {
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

  /** `fetch` for requests tagged as `tag`. */
  const fetchAs = store.delegating({
    name: "webRelay.fetchAs",
    implementation: (tag: Tag, input: RequestInfo | URL, init?: RequestInit) =>
      relayed({
        input,
        init,
        tag
      })
  });
  /** `fetch` for the entrypoint that asks. */
  const fetchOwn = store.delegating({
    name: "webRelay.fetch",
    implementation: (_unbound: null, input: RequestInfo | URL, init?: RequestInit) =>
      fetchAs(clock.tagFor(currentScope()))(input, init)
  });

  return {
    fetch: fetchOwn(null),
    fetchAs
  };
}
