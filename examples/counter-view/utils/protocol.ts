// The shapes of the messages between the counter's host and its page. Each side validates what it receives, since
// a message crossing the webview boundary is untyped data
import { createGuard } from "vscode-svelte/guard";
import * as z from "zod/mini";

import { MAX_STEP, MESSAGE } from "./messages.ts";

const pageMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal(MESSAGE.REQUEST_STATE) }),
  z.object({
    type: z.literal(MESSAGE.INCREMENT),
    by: z.int().check(z.minimum(1), z.maximum(MAX_STEP))
  }),
  z.object({ type: z.literal(MESSAGE.RESET) })
]);

const hostMessageSchema = z.object({
  type: z.literal(MESSAGE.STATE),
  count: z.int()
});

/** A message the page sends the host. */
export type PageMessage = z.infer<typeof pageMessageSchema>;

/** A message the host sends the page. */
export type HostMessage = z.infer<typeof hostMessageSchema>;

/** Guards what the host receives. */
export const isPageMessage = createGuard(pageMessageSchema);

/** Guards what the page receives. */
export const isHostMessage = createGuard(hostMessageSchema);
