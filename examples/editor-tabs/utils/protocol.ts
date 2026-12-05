// The shape of a palette file and of the messages between the host and its pages. Each side validates what it
// receives, since a message crossing the webview boundary is untyped data, and so is a file
import { createGuard } from "vscode-svelte/guard";
import * as z from "zod/mini";

import { MAX_NAME_LENGTH, MESSAGE } from "./messages.ts";

/** A color as `<input type="color">` takes it. */
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

const colorsSchema = z.array(
  z.object({
    name: z.string().check(z.maxLength(MAX_NAME_LENGTH)),
    value: z.string().check(z.regex(HEX_COLOR))
  })
);

const pageMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal(MESSAGE.REQUEST_STATE) }),
  z.object({
    type: z.literal(MESSAGE.SET_COLORS),
    colors: colorsSchema
  })
]);

const hostMessageSchema = z.object({
  type: z.literal(MESSAGE.STATE),
  /** The palette's file name; empty when no palette is open. */
  title: z.string(),
  /** `null` when the file is not a valid palette. */
  colors: z.nullable(colorsSchema)
});

/** The colors of a palette, in order. */
export type Colors = z.infer<typeof colorsSchema>;

/** A message a page sends the host. */
export type PageMessage = z.infer<typeof pageMessageSchema>;

/** A message the host sends a page. */
export type HostMessage = z.infer<typeof hostMessageSchema>;

/** Guards a palette file's content. */
export const isPaletteFile = createGuard(z.object({ colors: colorsSchema }));

/** Guards what the host receives. */
export const isPageMessage = createGuard(pageMessageSchema);

/** Guards what a page receives. */
export const isHostMessage = createGuard(hostMessageSchema);
