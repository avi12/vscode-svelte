// The messages on `vscode-relay`'s pipes, one JSON object per line, tagged by their kind: `{"request":{...}}`. The
// names come from `wire.generated.cjs`, which the schema `vscode-relay` derives from its types decides

import type { Zod } from "#runtime/native/server/protocol.ts";

import type { RelayReason } from "./failure.ts";
import { FailureReason, OnAbort, ProxyRoute, RelayCommand, RelayEvent } from "./wire.generated.ts";

/** One answer of the relay. */
export interface HeadEvent {
  type: typeof RelayEvent.HEAD;
  id: number;
  status: number;
  statusText: string;
  url: string;
  redirected: boolean;
  headers: [string, string][];
}
interface ChunkEvent {
  type: typeof RelayEvent.CHUNK;
  id: number;
  data: string;
}
interface EndEvent {
  type: typeof RelayEvent.END;
  id: number;
}
interface ErrorEvent {
  type: typeof RelayEvent.ERROR;
  id: number;
  message: string;
  reason?: RelayReason | undefined;
}
/** One event of the relay's answer to a request. */
export type Answer = HeadEvent | ChunkEvent | EndEvent | ErrorEvent;

/** The schema of a line the relay wrote, parsed to its kind and fields. */
export function createAnswerSchema(z: Zod) {
  const id = z.number();
  const lines = z.union([
    z.object({
      [RelayEvent.HEAD]: z.object({
        id,
        status: z.number(),
        statusText: z.string(),
        url: z.string(),
        redirected: z.boolean(),
        headers: z.array(z.tuple([z.string(), z.string()]))
      })
    }),
    z.object({
      [RelayEvent.CHUNK]: z.object({
        id,
        data: z.string()
      })
    }),
    z.object({ [RelayEvent.END]: z.object({ id }) }),
    z.object({
      [RelayEvent.ERROR]: z.object({
        id,
        message: z.string(),
        reason: z.optional(z.enum(Object.values(FailureReason)))
      })
    })
  ]);
  return {
    parse(line: string) {
      const answer = lines.parse(JSON.parse(line));
      if (RelayEvent.HEAD in answer) {
        return {
          type: RelayEvent.HEAD,
          ...answer[RelayEvent.HEAD]
        };
      }

      if (RelayEvent.CHUNK in answer) {
        return {
          type: RelayEvent.CHUNK,
          ...answer[RelayEvent.CHUNK]
        };
      }

      if (RelayEvent.END in answer) {
        return {
          type: RelayEvent.END,
          ...answer[RelayEvent.END]
        };
      }

      return {
        type: RelayEvent.ERROR,
        ...answer[RelayEvent.ERROR]
      };
    }
  };
}

export { FailureReason };
export { RelayCommand };
export { RelayEvent };
export { OnAbort };
export { ProxyRoute };
