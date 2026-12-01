// The shape of the message the swatches page sends the host, which validates it: a message crossing the webview
// boundary is untyped data. The page imports only its type, so it carries no validation code
import { createGuard } from "vscode-svelte/guard";
import * as zod from "zod/mini";

import { MESSAGE } from "./messages.ts";

/** A workbench color id, such as `editor.background`: letters in dotted parts, so it is safe in a pattern too. */
const COLOR_ID = /^[a-zA-Z]+(?:\.[a-zA-Z]+)+$/;

const pageMessageSchema = zod.object({
  type: zod.literal(MESSAGE.EDIT_COLOR),
  colorId: zod.string().check(zod.regex(COLOR_ID))
});

/** A message the page sends the host. */
export type PageMessage = zod.infer<typeof pageMessageSchema>;

/** Guards what the host receives. */
export const isPageMessage = createGuard(pageMessageSchema);
