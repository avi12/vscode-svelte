import * as z from "zod/mini";

// `fetch` that goes through the host when the page's own is stopped by CORS
import { createGuard } from "#lib/zod-guard.ts";
import { defineOn } from "#web/parity/install.ts";
import { ParityMember } from "#web/parity/port.ts";
import type { ParityPort } from "#web/parity/port.ts";

const isRelayed = createGuard(
  z.object({
    status: z.number(),
    statusText: z.string(),
    headers: z.array(z.tuple([z.string(), z.string()])),
    body: z.instanceof(Uint8Array)
  })
);
/** Statuses a `Response` may not carry a body for. */
const NULL_BODY_STATUSES = new Set([101, 204, 205, 304]);

/**
 * `fetch` that tries the page's own, and when that fails as a network or CORS error (a `TypeError`, as the web
 * reports both without telling them apart), sends the same request through the host. Differences from the web: the
 * relayed response is fully buffered, has no streaming and is never `opaque`, and `credentials` are the host's.
 */
export function createRelayFetch({ native, port }: { native: typeof fetch; port: ParityPort }) {
  return async function relayFetch(input: RequestInfo | URL, init?: RequestInit) {
    const request = new Request(input, init);
    const retry = request.clone();
    try {
      return await native(request);
    } catch (error) {
      const isNetworkFailure = error instanceof TypeError && !request.signal.aborted;
      if (!isNetworkFailure) {
        throw error;
      }

      const relayed = await relay({
        request: retry,
        port
      });
      if (relayed === undefined) {
        throw error;
      }

      return relayed;
    }
  };
}

async function relay({ request, port }: { request: Request; port: ParityPort }) {
  const body = request.body === null ? undefined : new Uint8Array(await request.arrayBuffer());
  const answer = await port.call(ParityMember.FETCH, [
    {
      url: request.url,
      method: request.method,
      headers: [...request.headers],
      body
    }
  ]);
  if (!isRelayed(answer)) {
    return undefined;
  }

  return new Response(NULL_BODY_STATUSES.has(answer.status) ? null : new Uint8Array(answer.body), {
    status: answer.status,
    statusText: answer.statusText,
    headers: answer.headers
  });
}

/** Installs the relaying `fetch` on `scope`; opt in, as the host's `fetch` is not the page's origin. */
export function installRelayFetch({ scope, port }: { scope: { fetch: typeof fetch }; port: ParityPort }) {
  return defineOn({
    target: scope,
    key: "fetch",
    value: createRelayFetch({
      native: scope.fetch.bind(scope),
      port
    })
  });
}
