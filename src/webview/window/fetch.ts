// A page's `fetch` through the host, for what CORS stops; the host's `allow.fetchOrigins` names where it may go

import { createGuard } from "#lib/zod-guard.ts";

import { requestHost } from "./client.ts";
import { WINDOW_METHOD } from "./schema/names.ts";
import { relayedResponseSchema } from "./schema/workspace.ts";

const isRelayed = createGuard(relayedResponseSchema);

/** Bytes per `String.fromCharCode` call, which a longer argument list overflows. */
const CHUNK = 8192;

function toBase64(bytes: Uint8Array) {
  let binary = "";
  for (let start = 0; start < bytes.length; start += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(start, start + CHUNK));
  }

  return btoa(binary);
}

function fromBase64(text: string) {
  return Uint8Array.from(atob(text), char => char.codePointAt(0) ?? 0);
}

/** A request as the parity layer builds it: the body as bytes. */
interface HostFetchRequest {
  url: string;
  method: string;
  headers: [string, string][];
  body?: Uint8Array | undefined;
}

/** Sends `request` through the host, and answers its status, headers and body as bytes. */
export async function hostFetch({ body, ...request }: HostFetchRequest) {
  const answer = await requestHost({
    call: {
      method: WINDOW_METHOD.FETCH,
      args: {
        ...request,
        body: body === undefined ? undefined : toBase64(body)
      }
    },
    isAnswer: isRelayed
  });
  return {
    ...answer,
    body: fromBase64(answer.body)
  };
}
