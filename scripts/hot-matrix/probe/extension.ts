// The matrix's eyes in the extension host of its own VS Code: runs what it is posted, with `vscode` in scope.
// It listens on the loopback address only, for requests that carry the run's secret.
import { writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createRequire } from "node:module";
import { inspect } from "node:util";

import * as vscode from "vscode";

import { PROBE } from "./names.ts";

const LOOPBACK = "127.0.0.1";
const HttpStatus = {
  SUCCEEDED: 200,
  FORBIDDEN: 403,
  FAILED: 500
} as const;

const AsyncFunction = async function () {}.constructor;

async function answer({ request, response }: { request: IncomingMessage; response: ServerResponse }) {
  if (request.headers[PROBE.TOKEN_HEADER] !== process.env[PROBE.TOKEN_VARIABLE]) {
    response.writeHead(HttpStatus.FORBIDDEN).end();
    return;
  }

  const chunks = await Array.fromAsync(request);
  try {
    const run = AsyncFunction("vscode", "require", Buffer.concat(chunks).toString());
    const value: unknown = await run(vscode, createRequire(import.meta.url));
    response.writeHead(HttpStatus.SUCCEEDED).end(JSON.stringify({ value }));
  } catch (error) {
    response.writeHead(HttpStatus.FAILED).end(inspect(error));
  }
}

export function activate(context: vscode.ExtensionContext) {
  const server = createServer((request, response) => {
    answer({
      request,
      response
    }).catch(error => console.error(error));
  });
  server.listen(0, LOOPBACK, () => {
    const address = server.address();
    const file = process.env[PROBE.PORT_FILE_VARIABLE];
    if (file && typeof address === "object" && address) {
      writeFileSync(file, String(address.port));
    }
  });
  context.subscriptions.push({ dispose: () => server.close() });
}
