// @ts-check
// The messages between the loader and `vscode-hot`: the server side and the contract are hot-core's `PROTOCOL.md`.
// Only the messages a host without `import.meta.hot` needs are here
"use strict";

/** The line `vscode-hot` prints on stderr once the extension's settings differ. */
const SETTINGS_CHANGED = "vscode-hot: settings changed";

/** The `type` of the messages. */
const MESSAGE = Object.freeze({
  START: "start",
  MODULE: "module",
  FAILED: "failed",
  COMPILE: "compile",
  UPDATE: "update",
  RESTART: "restart",
  FETCH: "fetch",
  COMPILED: "compiled",
  COMPILE_FAILED: "compileFailed",
  APPLIED: "applied"
});

/** @typedef {typeof import("zod/mini")} Zod */
/** @typedef {ReturnType<typeof createServerMessageSchema>} ServerMessageSchema */
/** @typedef {import("zod/mini").infer<ServerMessageSchema>} ServerMessage */
/** @typedef {{ id: string, code: string }} PushedModule */

/**
 * What the server sends, checked at the boundary.
 * @param {Zod} z
 */
function createServerMessageSchema(z) {
  const requestId = z.int();
  const id = z.string().check(z.minLength(1));
  const modules = z.array(
    z.object({
      id,
      code: z.string()
    })
  );
  const invalidated = z.array(id);
  return z.discriminatedUnion("type", [
    z.object({
      type: z.literal(MESSAGE.START),
      entry: id
    }),
    z.object({
      type: z.literal(MESSAGE.MODULE),
      requestId,
      id,
      code: z.string()
    }),
    z.object({
      type: z.literal(MESSAGE.FAILED),
      requestId,
      message: z.string()
    }),
    z.object({
      type: z.literal(MESSAGE.COMPILE),
      requestId,
      id,
      source: z.string()
    }),
    // The boundaries of an update go unread: no host module accepts one, so an edit reaches the entry
    z.object({
      type: z.literal(MESSAGE.UPDATE),
      invalidated,
      modules
    }),
    z.object({
      type: z.literal(MESSAGE.RESTART),
      invalidated,
      modules
    })
  ]);
}

module.exports = {
  MESSAGE,
  createServerMessageSchema,
  SETTINGS_CHANGED
};
