// The loader's `fetch` for the host modules in `dev`: `vscode-relay` owns each request, so a hot swap neither cancels
// nor resends it. The process starts with the first request and lives as long as the loader does, across every
// generation and module runner. What it cannot hold goes to Node's own `fetch`

import { importFromFolder } from "#runtime/host/import-from-folder.ts";
import type { Log } from "#runtime/host/log.ts";
import { retiredUnlessPending } from "#runtime/live/operations/invocations.ts";
import { runnableCopy } from "#runtime/native/runnable-copy.ts";
import type { Zod } from "#runtime/native/server/protocol.ts";

import { createConnection } from "./connection.ts";
import type { Connection } from "./connection.ts";
import { attempt, attemptAsync, RelayFailure } from "./failure.ts";
import type { RelayResult } from "./failure.ts";
import type { Tag } from "./generation-clock.ts";
import type { GenerationClock } from "./generation-clock.ts";
import { createAnswerSchema } from "./protocol.ts";
import { receiveResponse } from "./response.ts";
import { routeFor } from "./route.ts";
import type { HttpSettings } from "./route.ts";

/** The largest request body the relay takes; a larger one is not worth copying through a pipe. */
export const MAX_REQUEST_BYTES = 8 * 1024 * 1024;
const WEB_PROTOCOLS = new Set(["http:", "https:"]);
/** The one redirect mode the relay follows. */
const FOLLOW_REDIRECTS = "follow";
/** Options of `fetch` only Node's own can honor. */
const NODE_ONLY_OPTIONS = ["dispatcher", "integrity"];

type FetchArguments = Parameters<typeof fetch>;

interface RelayParts {
  /** The `vscode-relay` executable; none sends everything plainly. */
  binary: () => string | undefined;
  /** vscode-svelte's folder, whose dependencies are imported. */
  packageFolder: string;
  /** Writes to the output channel. */
  log: Log;
  /** Tells the generations apart. */
  clock: GenerationClock;
  /** The entrypoint the running code serves. */
  currentScope: () => string | undefined;
  /** VS Code's `http` settings as they are now. */
  httpSettings?: () => HttpSettings | undefined;
}

/** Whether what is asked can be sent again from its arguments: a stream cannot. */
function isReplayable([input, init]: FetchArguments) {
  const body = Object(init?.body);
  const isStream = Symbol.asyncIterator in body || body instanceof ReadableStream;
  const isRequestBody = input instanceof Request && input.body !== null && init?.body === undefined;
  const isNodeOnly = NODE_ONLY_OPTIONS.some(option => option in Object(init));
  return !isStream && !isRequestBody && !isNodeOnly;
}

/** Sends an extension's requests through the relay program. */
export function createRelay({
  binary,
  packageFolder,
  log,
  clock,
  currentScope,
  httpSettings = () => undefined
}: RelayParts) {
  let connection: Connection | undefined;

  let schema: Promise<RelayResult<Zod>> | undefined;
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

  async function relayed({ args, tag }: { args: FetchArguments; tag: Tag }) {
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
    /** `fetch` for the code that calls it. */
    fetch: (...args: FetchArguments) =>
      // The tag is read before anything is awaited, as a swap may happen meanwhile
      relayed({
        args,
        tag: clock.tagFor(currentScope())
      }),
    /** `fetch` for requests tagged as `tag`, whoever calls it. */
    fetchAs:
      (tag: Tag) =>
      (...args: FetchArguments) =>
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
