// @ts-check
// The messages on `vscode-relay`'s pipes, one JSON object per line, tagged by their kind: `{"request":{...}}`. The
// names match `tooling/crates/vscode-relay/src/protocol.rs`
"use strict";

/** What the loader asks. */
const RelayCommand = Object.freeze(
  /** @type {const} */ ({
    REQUEST: "request",
    ABORT: "abort",
    DELIVERED: "delivered",
    PULL: "pull"
  })
);

/** What the relay answers. */
const RelayEvent = Object.freeze(
  /** @type {const} */ ({
    HEAD: "head",
    CHUNK: "chunk",
    END: "end",
    ERROR: "error"
  })
);

/** What becomes of the request an abort stops reading. */
const OnAbort = Object.freeze(
  /** @type {const} */ ({
    CANCEL: "cancel",
    KEEP: "keep"
  })
);

/**
 * One answer of the relay.
 * @typedef {{ type: typeof RelayEvent.HEAD, id: number, status: number, statusText: string, url: string, redirected: boolean, headers: [string, string][] }} HeadEvent
 * @typedef {{ type: typeof RelayEvent.CHUNK, id: number, data: string }} ChunkEvent
 * @typedef {{ type: typeof RelayEvent.END, id: number }} EndEvent
 * @typedef {{ type: typeof RelayEvent.ERROR, id: number, message: string }} ErrorEvent
 * @typedef {HeadEvent | ChunkEvent | EndEvent | ErrorEvent} Answer
 */

/**
 * The schema of a line the relay wrote, parsed to its kind and fields.
 * @param {import("../native/server/protocol.cjs").Zod} z
 */
function createAnswerSchema(z) {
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
        message: z.string()
      })
    })
  ]);
  return {
    /** @param {string} line @returns {Answer} */
    parse(line) {
      const [[type, fields] = []] = Object.entries(lines.parse(JSON.parse(line)));
      return /** @type {Answer} */ ({
        type,
        ...Object(fields)
      });
    }
  };
}

module.exports = {
  RelayCommand,
  RelayEvent,
  OnAbort,
  createAnswerSchema
};
