// @ts-check
// The messages on `vscode-relay`'s pipes, one JSON object per line, tagged by their kind: `{"request":{...}}`. The
// names come from `wire.generated.cjs`, which the schema `vscode-relay` derives from its types decides
"use strict";

const { FailureReason, OnAbort, ProxyRoute, RelayCommand, RelayEvent } = require("./wire.generated.cjs");

/**
 * One answer of the relay.
 * @typedef {{ type: typeof RelayEvent.HEAD, id: number, status: number, statusText: string, url: string, redirected: boolean, headers: [string, string][] }} HeadEvent
 * @typedef {{ type: typeof RelayEvent.CHUNK, id: number, data: string }} ChunkEvent
 * @typedef {{ type: typeof RelayEvent.END, id: number }} EndEvent
 * @typedef {{ type: typeof RelayEvent.ERROR, id: number, message: string, reason?: import("./failure.cjs").RelayReason }} ErrorEvent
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
        message: z.string(),
        reason: z.optional(z.enum(Object.values(FailureReason)))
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
  FailureReason,
  RelayCommand,
  RelayEvent,
  OnAbort,
  ProxyRoute,
  createAnswerSchema
};
