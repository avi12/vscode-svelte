// The messages between the loader and `vscode-hot`: the server side and the contract are hot-core's `PROTOCOL.md`.

import type * as miniTypes from "zod/mini";

/**
 * What the loader and `vscode-hot` must agree on: raised with each change of the messages or the command line. The loader
 * passes it, and `vscode-hot` refuses another; its build reads it from this line.
 */
export const PROTOCOL_VERSION = 1;
export const PROTOCOL_FLAG = "--protocol";

/** The line `vscode-hot` prints on stderr once the extension's settings differ. */
export const SETTINGS_CHANGED = "vscode-hot: settings changed";

/** The `type` of the messages. */
export const MESSAGE = Object.freeze({
  START: "start",
  MODULE: "module",
  FAILED: "failed",
  COMPILE: "compile",
  UPDATE: "update",
  RESTART: "restart",
  FETCH: "fetch",
  ACCEPTS: "accepts",
  INVALIDATE: "invalidate",
  COMPILED: "compiled",
  COMPILE_FAILED: "compileFailed",
  APPLIED: "applied"
});

/** The zod that the schemas are built with. */
export type Zod = typeof miniTypes;
type ServerMessageSchema = ReturnType<typeof createServerMessageSchema>;
/** A message that the server sends. */
export type ServerMessage = miniTypes.infer<ServerMessageSchema>;
/** A module that the server pushed. */
export interface PushedModule {
  id: string;
  code: string;
}

/** What the server sends, checked at the boundary. */
export function createServerMessageSchema(z: Zod) {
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
    z.object({
      type: z.literal(MESSAGE.UPDATE),
      boundaries: z.array(
        z.object({
          id,
          acceptedBy: id
        })
      ),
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
