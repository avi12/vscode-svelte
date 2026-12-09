// The host's `fetch` for a page, within the origins its allowance names
import type { z } from "zod/mini";

import { HttpMethod } from "#web/core/http-method.ts";
import type { WindowAllowance } from "#webview/window/host/allowance.ts";
import type { relayFetchSchema } from "#webview/window/schema/workspace.ts";

/** The largest answer a page is sent (5 MiB); a message holds it whole. */
const MAX_RESPONSE_BYTES = 5_242_880;
/** How long the host waits for the answer. */
const TIMEOUT_MS = 30_000;

/** Whether a method may carry a body. */
function hasBody(method: string) {
  return method !== HttpMethod.GET && method !== HttpMethod.HEAD;
}

/** Fetches for the page; a redirect out of the allowed origins is refused, and so is an answer too large to send. */
export async function relayFetch({
  request,
  allow
}: {
  request: z.output<typeof relayFetchSchema>;
  allow: WindowAllowance;
}) {
  const response = await fetch(request.url, {
    method: request.method,
    headers: request.headers,
    body: request.body === undefined || !hasBody(request.method) ? null : Buffer.from(request.body, "base64"),
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  const { origin } = new URL(response.url);
  if (allow.fetchOrigins?.includes(origin) !== true) {
    throw new Error(`The request was sent on to "${origin}", which the page may not fetch from`);
  }

  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.byteLength > MAX_RESPONSE_BYTES) {
    throw new Error(`The answer is larger than ${MAX_RESPONSE_BYTES} bytes`);
  }

  return {
    status: response.status,
    statusText: response.statusText,
    headers: [...response.headers],
    body: bytes.toString("base64")
  };
}
