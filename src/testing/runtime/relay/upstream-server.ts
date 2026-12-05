// A web server on this machine that counts what reaches it, and answers when the test says so
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { TestContext } from "node:test";
import { setTimeout } from "node:timers/promises";

const HOST = "127.0.0.1";
const POLL_MILLISECONDS = 20;
const WAIT_MILLISECONDS = 15_000;

/** One request that reached the server. */
interface Hit {
  url: string;
  authorization: string | undefined;
  response: ServerResponse;
  /** Whether its connection closed before it was answered. */
  isCancelled(): boolean;
}

/** Resolves once `condition` holds; fails with `description` when it doesn't within the wait. */
export async function until({ condition, description }: { condition: () => boolean; description: string }) {
  const deadline = performance.now() + WAIT_MILLISECONDS;
  while (!condition()) {
    if (performance.now() > deadline) {
      throw new Error(`Timed out waiting for ${description}`);
    }

    await setTimeout(POLL_MILLISECONDS);
  }
}

/** A server that leaves each request open for the test to answer; closed with the test. */
export async function upstream(context: Pick<TestContext, "after">) {
  const hits: Hit[] = [];
  function take(...[request, response]: [IncomingMessage, ServerResponse]) {
    let isCancelled = false;
    response.on("close", () => {
      isCancelled = !response.writableFinished;
    });
    hits.push({
      url: request.url ?? "",
      authorization: request.headers.authorization,
      response,
      isCancelled: () => isCancelled
    });
  }
  const server = createServer(take);
  await new Promise<void>(resolve => {
    server.listen(0, HOST, resolve);
  });
  context.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const address = server.address();
  const port = typeof address === "object" ? address?.port : undefined;
  return {
    hits,
    url: `http://${HOST}:${port}`,
    /** The request number `index`, once it arrived. */
    async hit(index: number) {
      await until({
        condition: () => hits.length > index,
        description: `request ${index + 1}`
      });
      const found = hits[index];
      if (!found) {
        throw new Error(`No request ${index + 1}`);
      }

      return found;
    }
  };
}
