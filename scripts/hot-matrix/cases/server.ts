// The local server the request and download cases send to
import { createServer } from "node:http";
import { setTimeout as delay } from "node:timers/promises";

/** The query parameter that holds the end of an answer back, in milliseconds. */
export const HOLD = "hold";

/** The path that streams a known file slowly: `STREAM.CHUNKS` pieces, one every `STREAM.INTERVAL_MS`. */
export const STREAM_PATH = "/stream";
export const STREAM = {
  CHUNKS: 20,
  INTERVAL_MS: 200,
  CHUNK_BYTES: 8192
} as const;

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** One piece of the streamed file, the same every time. */
export function streamChunk(index: number) {
  return Buffer.alloc(STREAM.CHUNK_BYTES, `${LETTERS.charAt(index % LETTERS.length)}${index}.`);
}

/** The query parameter that holds a whole answer back, its headers too, until `release` of its path. */
export const GATE = "gate";

/**
 * Answers every request with `body`; one with the `hold` parameter gets `first`, and `last` only that much later, so
 * a change can be made while it is in flight.
 */
export async function requestServer() {
  const asked = new Map<string, number>();
  const gates = new Map<string, () => void>();
  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    asked.set(url.pathname, (asked.get(url.pathname) ?? 0) + 1);

    if (url.pathname === STREAM_PATH) {
      response.writeHead(200, {
        "content-type": "application/octet-stream",
        "content-length": STREAM.CHUNKS * STREAM.CHUNK_BYTES
      });
      for (let index = 0; index < STREAM.CHUNKS; index += 1) {
        response.write(streamChunk(index));
        await delay(STREAM.INTERVAL_MS);
      }

      response.end();
      return;
    }

    if (url.searchParams.has(GATE)) {
      const gate = Promise.withResolvers<void>();
      gates.set(url.pathname, gate.resolve);
      await gate.promise;
    }

    const held = Number(url.searchParams.get(HOLD));
    if (!held) {
      response.end("body");
      return;
    }

    response.writeHead(200, {
      "content-type": "text/plain",
      "content-length": "first last".length
    });
    response.write("first ");
    await delay(held);
    response.end("last");
  });
  const { promise, resolve } = Promise.withResolvers<void>();
  server.listen(0, "127.0.0.1", resolve);
  await promise;
  const address = server.address();
  const port = typeof address === "object" ? address?.port : undefined;
  return {
    origin: `http://127.0.0.1:${port}`,
    /** How many requests named `path`. */
    hits: (path: string) => asked.get(path) ?? 0,
    release: (path: string) => gates.get(path)?.(),
    close: () => server.close()
  };
}

export type RequestServer = Awaited<ReturnType<typeof requestServer>>;
