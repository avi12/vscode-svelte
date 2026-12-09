// The loopback server of one device page. It listens across hot swaps, so the open page keeps its origin, and with it
// VS Code's grants, its streams and its devices; every request is answered by the current generation's `handle`
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";

import * as z from "zod";

import { createChannel } from "#web/core/channel.ts";
import type { Channel } from "#web/core/channel.ts";

const TOKEN_BYTES = 24;
const LOOPBACK = "127.0.0.1";
const UNAVAILABLE = 503;
/**
 * `lasting-handles.cjs` of the runtime reads this set of the handles no swap closes. A host module under `dev` cannot
 * import a CommonJS file, so the two share the set by its symbol.
 */
const LASTING_HANDLES: unique symbol = Symbol.for("vscode-svelte.lasting-handles");

const address = z.object({ port: z.number() });

/** What a device page's server holds across hot swaps. */
export interface DeviceServer {
  server: Server;
  /** The secret first segment of the page's path: other local programs do not know it. */
  token: string;
  port: number;
  /** The open event streams of the page. */
  clients: Set<ServerResponse>;
  /** What the page sent. */
  incoming: Channel<[message: unknown]>;
  handle: ((request: IncomingMessage, response: ServerResponse) => void) | undefined;
}

/** Keeps the handle over swaps: its maker closes it itself. */
function keepOverSwaps(handle: object) {
  const shared: Record<symbol, WeakSet<object> | undefined> = Object(globalThis);
  shared[LASTING_HANDLES] ??= new WeakSet();
  shared[LASTING_HANDLES]?.add(handle);
}

/** A server on a free port of the loopback address. */
export async function listen() {
  const entry: DeviceServer = {
    server: createServer((request, response) => {
      if (entry.handle === undefined) {
        response.writeHead(UNAVAILABLE).end();
        return;
      }

      entry.handle(request, response);
    }),
    token: randomBytes(TOKEN_BYTES).toString("base64url"),
    port: 0,
    clients: new Set(),
    incoming: createChannel<[message: unknown]>(true),
    handle: undefined
  };
  keepOverSwaps(entry.server);
  entry.server.listen(0, LOOPBACK);
  await once(entry.server, "listening");
  entry.port = address.parse(entry.server.address()).port;
  entry.server.unref();
  return entry;
}

/** The origin the extension host reaches `entry` at. */
export function localOrigin({ port }: DeviceServer) {
  return `http://${LOOPBACK}:${port}`;
}

/** Ends the page's streams and the server. */
export function closeServer(entry: DeviceServer) {
  entry.handle = undefined;
  for (const client of entry.clients) {
    client.end();
  }

  entry.clients.clear();
  entry.server.close();
  entry.server.closeAllConnections();
}
