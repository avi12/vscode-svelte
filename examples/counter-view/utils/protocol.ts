// The shapes of the messages between the counter's host and its page. Each side validates what it receives, since
// a message crossing the webview boundary is untyped data
import { createGuard } from "vscode-svelte/guard";
import * as zod from "zod/mini";

import { MAX_STEP, MESSAGE } from "./messages.ts";

const pageMessageSchema = zod.discriminatedUnion("type", [
  zod.object({ type: zod.literal(MESSAGE.REQUEST_STATE) }),
  zod.object({
    type: zod.literal(MESSAGE.INCREMENT),
    by: zod.int().check(zod.minimum(1), zod.maximum(MAX_STEP))
  }),
  zod.object({ type: zod.literal(MESSAGE.RESET) })
]);

const hostMessageSchema = zod.object({
  type: zod.literal(MESSAGE.STATE),
  count: zod.int()
});

/** A message the page sends the host. */
export type PageMessage = zod.infer<typeof pageMessageSchema>;

/** A message the host sends the page. */
export type HostMessage = zod.infer<typeof hostMessageSchema>;

/** Guards what the host receives. */
export const isPageMessage = createGuard(pageMessageSchema);

/** Guards what the page receives. */
export const isHostMessage = createGuard(hostMessageSchema);
