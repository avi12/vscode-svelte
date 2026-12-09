// The messages between the typed page client and the host's api bridge. A second envelope beside the window
// bridge's, so the 25 allow-listed window methods keep their messages as they are. Both sides validate what they receive
import * as z from "zod/mini";

import { createGuard } from "#lib/zod-guard.ts";

/** The key of every message of the api bridge. */
export const API_MESSAGE = "vscodeSvelteApi";

/** What a page does with a member or a handle. */
export const API_OP = {
  /** Calls a function of a namespace, or of a handle. */
  CALL: "call",
  /** Reads a value of a namespace, or a property of a handle. */
  GET: "get",
  /** Writes a property of a handle. */
  SET: "set"
} as const;

/** The kinds of message a page sends. */
export const API_PAGE_KIND = {
  INVOKE: "invoke",
  LISTEN: "listen",
  UNLISTEN: "unlisten",
  /** Releases one handle, or with no handle the whole scope. */
  RELEASE: "release",
  /** Asked after a host swap: a call the new host does not run was lost with the old one. */
  CHECK: "check"
} as const;

/** The kinds of message the host sends. */
export const API_HOST_KIND = {
  RESULT: "result",
  FAILURE: "failure",
  SUBSCRIBED: "subscribed",
  EVENT: "event"
} as const;

/** What a call addresses: a member by its path, or a member of a handle the host holds. */
export const API_TARGET_KIND = {
  MEMBER: "member",
  HANDLE: "handle"
} as const;

const address = {
  session: z.string(),
  id: z.int()
};

/** The component's scope: handles and listeners of a scope end together. */
const scope = z.string().check(z.minLength(1));

const target = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal(API_TARGET_KIND.MEMBER),
    op: z.enum(API_OP),
    path: z.string(),
    args: z.array(z.unknown())
  }),
  z.object({
    kind: z.literal(API_TARGET_KIND.HANDLE),
    op: z.enum(API_OP),
    handle: z.string(),
    member: z.string(),
    args: z.array(z.unknown())
  })
]);

const pageMessageSchema = z.discriminatedUnion("kind", [
  z.object({
    ...address,
    kind: z.literal(API_PAGE_KIND.INVOKE),
    scope,
    target
  }),
  z.object({
    ...address,
    kind: z.literal(API_PAGE_KIND.LISTEN),
    scope,
    path: z.string()
  }),
  z.object({
    ...address,
    kind: z.literal([API_PAGE_KIND.UNLISTEN, API_PAGE_KIND.CHECK])
  }),
  z.object({
    ...address,
    kind: z.literal(API_PAGE_KIND.RELEASE),
    scope,
    handle: z.optional(z.string())
  })
]);

const hostMessageSchema = z.discriminatedUnion("kind", [
  z.object({
    ...address,
    kind: z.literal([API_HOST_KIND.RESULT, API_HOST_KIND.EVENT]),
    value: z.optional(z.unknown())
  }),
  z.object({
    ...address,
    kind: z.literal(API_HOST_KIND.FAILURE),
    error: z.string()
  }),
  z.object({
    ...address,
    kind: z.literal(API_HOST_KIND.SUBSCRIBED)
  })
]);

/** A message a page sends, inside its envelope. */
export type ApiPageMessage = z.infer<typeof pageMessageSchema>;

/** A message the host sends, inside its envelope. */
export type ApiHostMessage = z.infer<typeof hostMessageSchema>;

/** What a call addresses: a namespace member, or a member of a handle. */
export type ApiTarget = z.infer<typeof target>;

/** Whether a message is the api bridge's, valid or not, so it never reaches the extension's own listener. */
export const isApiEnvelope = createGuard(z.object({ [API_MESSAGE]: z.object({}) }));

/** Guards what the host receives. */
export const isApiPageEnvelope = createGuard(z.object({ [API_MESSAGE]: pageMessageSchema }));

/** Guards what the page receives. */
export const isApiHostEnvelope = createGuard(z.object({ [API_MESSAGE]: hostMessageSchema }));

/** Reads which call an invalid message was about, so the page's promise can still be rejected. */
export const isApiAddressedEnvelope = createGuard(z.object({ [API_MESSAGE]: z.object(address) }));
