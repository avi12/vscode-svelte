// The local server the request and download cases send to
import { createServer } from "node:http";
import { setTimeout as delay } from "node:timers/promises";

/** The query parameter that holds the end of an answer back, in milliseconds. */
export const HOLD = "hold";

/** The query parameter that holds a whole answer back, its headers too, in milliseconds. */
export const WAIT = "wait";

/**
 * Answers every request with `body`; one with the `hold` parameter gets `first`, and `last` only that much later, so
 * a change can be made while it is in flight.
 */
export async function requestServer() {
  const asked = new Map<string, number>();
  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    asked.set(url.pathname, (asked.get(url.pathname) ?? 0) + 1);
    await delay(Number(url.searchParams.get(WAIT)));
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
    close: () => server.close()
  };
}

export type RequestServer = Awaited<ReturnType<typeof requestServer>>;
