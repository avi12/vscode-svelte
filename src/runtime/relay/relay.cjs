// @ts-check
// The loader's `fetch` for the host modules in `dev`: `vscode-relay` owns each request, so a hot swap neither cancels
// nor resends it. The process starts with the first request and lives as long as the loader does, across every
// generation and module runner. What it cannot hold goes to Node's own `fetch`
"use strict";
const { importFromFolder } = require("../host/import-from-folder.cjs");
const { runnableCopy } = require("../native/runnable-copy.cjs");
const { retiredUnlessPending } = require("../live/invocations.cjs");
const { createConnection } = require("./connection.cjs");
const { RelayFailure, attempt, attemptAsync } = require("./failure.cjs");
const { createAnswerSchema } = require("./protocol.cjs");
const { receiveResponse } = require("./response.cjs");
const { routeFor } = require("./route.cjs");

/** The largest request body the relay takes; a larger one is not worth copying through a pipe. */
const MAX_REQUEST_BYTES = 8 * 1024 * 1024;
const WEB_PROTOCOLS = new Set(["http:", "https:"]);
/** The one redirect mode the relay follows. */
const FOLLOW_REDIRECTS = "follow";
/** Options of `fetch` only Node's own can honor. */
const NODE_ONLY_OPTIONS = ["dispatcher", "integrity"];

/** @typedef {import("./generation-clock.cjs").Tag} Tag */
/** @typedef {import("./connection.cjs").Connection} Connection */
/** @typedef {Parameters<typeof fetch>} FetchArguments */

/**
 * @typedef {object} RelayParts
 * @property {() => string | undefined} binary The `vscode-relay` executable; none sends everything plainly.
 * @property {string} packageFolder vscode-svelte's folder, whose dependencies are imported.
 * @property {import("../host/log.cjs").Log} log Writes to the output channel.
 * @property {import("./generation-clock.cjs").GenerationClock} clock Tells the generations apart.
 * @property {() => string | undefined} currentScope The entrypoint the running code serves.
 * @property {() => import("./route.cjs").HttpSettings | undefined} [httpSettings] VS Code's `http` settings as they are now.
 */

/**
 * Whether what is asked can be sent again from its arguments: a stream cannot.
 * @param {FetchArguments} args
 */
function isReplayable([input, init]) {
  const body = Object(init?.body);
  const isStream = Symbol.asyncIterator in body || body instanceof ReadableStream;
  const isRequestBody = input instanceof Request && input.body !== null && init?.body === undefined;
  const isNodeOnly = NODE_ONLY_OPTIONS.some(option => option in Object(init));
  return !isStream && !isRequestBody && !isNodeOnly;
}

/** @param {RelayParts} parts */
function createRelay({ binary, packageFolder, log, clock, currentScope, httpSettings = () => undefined }) {
  /** @type {Connection | undefined} */
  let connection;
  /** @type {Promise<import("./failure.cjs").RelayResult<import("../native/server/protocol.cjs").Zod>> | undefined} */
  let schema;
  let requestCount = 0;
  let isClosed = false;

  /** The program of the binary as it is now; none while it is missing. */
  function currentProgram() {
    const file = binary();
    if (file === undefined) {
      return undefined;
    }

    const copy = attempt({
      run: () => runnableCopy({ binary: file }),
      reason: RelayFailure.BINARY_UNAVAILABLE
    });
    return copy.ok ? copy.value : undefined;
  }

  /** The running relay, started if need be; a rebuilt one replaces it once nothing waits on it. */
  async function connect() {
    schema ??= attemptAsync({
      run: () =>
        importFromFolder({
          specifier: "zod/mini",
          folder: packageFolder
        }),
      reason: RelayFailure.SCHEMA_UNAVAILABLE
    });
    const imported = await schema;
    if (!imported.ok) {
      log(imported.error.message);
      return undefined;
    }

    const answers = createAnswerSchema(imported.value);
    if (isClosed) {
      return undefined;
    }

    const program = currentProgram();
    const isStale = connection && program !== undefined && connection.program !== program && connection.isIdle();
    if (isStale) {
      connection?.close();
      connection = undefined;
    }

    if (!connection && program !== undefined) {
      const started = createConnection({
        program,
        schema: answers,
        log,
        onLost() {
          if (connection === started) {
            connection = undefined;
          }
        }
      });
      connection = started;
    }

    return connection;
  }

  /** @param {{ args: FetchArguments, tag: Tag }} parts */
  async function relayed({ args, tag }) {
    const [input, init] = args;
    if (!isReplayable(args)) {
      return globalThis.fetch(input, init);
    }

    const request = new Request(input, init);
    const url = new URL(request.url);
    const isRelayable = WEB_PROTOCOLS.has(url.protocol) && request.redirect === FOLLOW_REDIRECTS;
    const route = isRelayable
      ? routeFor({
          url,
          settings: httpSettings(),
          env: process.env
        })
      : undefined;
    const running = route === undefined ? undefined : await connect();
    if (!running) {
      return globalThis.fetch(input, init);
    }

    // `fetch` rejects with the signal's own reason, which is this function's edge
    if (request.signal.aborted) {
      throw request.signal.reason;
    }

    const body = request.body === null ? null : Buffer.from(await request.arrayBuffer());
    if (body && body.byteLength > MAX_REQUEST_BYTES) {
      return globalThis.fetch(input, init);
    }

    if (request.signal.aborted) {
      throw request.signal.reason;
    }

    requestCount += 1;
    const id = requestCount;
    return receiveResponse({
      connection: running,
      id,
      request,
      isRetired: retiredUnlessPending(() => clock.isRetired(tag)),
      fields: {
        id,
        generation: tag.generation,
        scope: tag.scope ?? null,
        method: request.method,
        url: request.url,
        headers: [...request.headers],
        body: body?.toString("base64") ?? null,
        identity: init?.identity ?? null,
        route
      }
    });
  }

  return {
    /** `fetch` for the code that calls it. @param {FetchArguments} args */
    fetch: (...args) =>
      // The tag is read before anything is awaited, as a swap may happen meanwhile
      relayed({
        args,
        tag: clock.tagFor(currentScope())
      }),
    /** `fetch` for requests tagged as `tag`, whoever calls it. @param {Tag} tag @returns {typeof fetch} */
    fetchAs:
      tag =>
      (...args) =>
        relayed({
          args,
          tag
        }),
    async close() {
      isClosed = true;
      await connection?.close();
      connection = undefined;
    }
  };
}

module.exports = {
  createRelay,
  MAX_REQUEST_BYTES
};
