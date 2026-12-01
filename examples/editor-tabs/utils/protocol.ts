// The shape of a palette file and of the messages between the host and its pages. Each side validates what it
// receives, since a message crossing the webview boundary is untyped data, and so is a file
import { createGuard } from "vscode-svelte/guard";
import * as zod from "zod/mini";

import { MAX_NAME_LENGTH, MESSAGE } from "./messages.ts";

/** A color as `<input type="color">` takes it. */
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

const colorsSchema = zod.array(
  zod.object({
    name: zod.string().check(zod.maxLength(MAX_NAME_LENGTH)),
    value: zod.string().check(zod.regex(HEX_COLOR))
  })
);

const pageMessageSchema = zod.discriminatedUnion("type", [
  zod.object({ type: zod.literal(MESSAGE.REQUEST_STATE) }),
  zod.object({
    type: zod.literal(MESSAGE.SET_COLORS),
    colors: colorsSchema
  })
]);

const hostMessageSchema = zod.object({
  type: zod.literal(MESSAGE.STATE),
  /** The palette's file name; empty when no palette is open. */
  title: zod.string(),
  /** `null` when the file is not a valid palette. */
  colors: zod.nullable(colorsSchema)
});

/** The colors of a palette, in order. */
export type Colors = zod.infer<typeof colorsSchema>;

/** A message a page sends the host. */
export type PageMessage = zod.infer<typeof pageMessageSchema>;

/** A message the host sends a page. */
export type HostMessage = zod.infer<typeof hostMessageSchema>;

/** Guards a palette file's content. */
export const isPaletteFile = createGuard(zod.object({ colors: colorsSchema }));

/** Guards what the host receives. */
export const isPageMessage = createGuard(pageMessageSchema);

/** Guards what a page receives. */
export const isHostMessage = createGuard(hostMessageSchema);
