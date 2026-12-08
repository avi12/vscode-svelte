// The HTTP server on the loopback address. Only requests below the secret path the loader holds are answered
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { text } from "node:stream/consumers";

import { HttpStatus } from "#shared/http.ts";

import { describe, log } from "./report.ts";
import type { Asked } from "./routes.ts";

export const LOOPBACK = "127.0.0.1";
/** The address a loader written earlier holds, which an open window still asks. */
const WRITTEN_ADDRESS = /http:\/\/127\.0\.0\.1:(\d+)\/([\da-f-]{36})/u;

function readWritten(file: string) {
  try {
    return WRITTEN_ADDRESS.exec(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

/** The port and secret of the loader written to `file` before, or new ones. */
export function addressFor(file: string) {
  const written = readWritten(file);
  return {
    port: Number(written?.[1] ?? 0),
    token: written?.[2] ?? randomUUID()
  };
}

interface Handling {
  token: string;
  answer: (asked: Asked) => Promise<unknown>;
  /** Called as a request of the loader comes and as it is answered. */
  onSeen: () => void;
}

interface Exchange extends Handling {
  request: IncomingMessage;
  response: ServerResponse;
}

async function handle({ token, answer, onSeen, request, response }: Exchange) {
  // The web extension host asks from another origin, and Chrome asks first for a local address
  response.setHeader("Access-Control-Allow-Origin", "*");
  response.setHeader("Access-Control-Allow-Private-Network", "true");

  if (request.method === "OPTIONS") {
    response.writeHead(HttpStatus.NO_CONTENT).end();
    return;
  }

  const { pathname, searchParams } = new URL(request.url ?? "/", `http://${LOOPBACK}`);
  const [, secret, route = ""] = pathname.split("/");
  if (secret !== token) {
    response.writeHead(HttpStatus.NOT_FOUND).end();
    return;
  }

  onSeen();
  const answered = await answer({
    route,
    query: searchParams,
    method: request.method ?? "GET",
    body: await text(request)
  });
  onSeen();
  const status = answered === undefined ? HttpStatus.NOT_FOUND : HttpStatus.OK;
  response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(answered ?? {}));
}

/** Listens on `port` when it is free, else on any, and returns the server and the port it got. */
export async function listen({ port: wanted, ...handling }: Handling & { port: number }) {
  const server = createServer((request, response) => {
    handle({
      ...handling,
      request,
      response
    }).catch(error => {
      log(describe(error));
      response.writeHead(HttpStatus.SERVER_ERROR).end();
    });
  });
  async function on(port: number) {
    server.listen(port, LOOPBACK);
    await once(server, "listening");
  }
  try {
    await on(wanted);
  } catch {
    await on(0);
  }

  const address = server.address();
  return {
    server,
    port: typeof address === "object" && address ? address.port : 0
  };
}
