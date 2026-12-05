// @ts-check
// The matrix's eyes in the extension host of its own VS Code: runs what it is posted, with `vscode` in scope.
// It listens on the loopback address only, for requests that carry the run's secret.
"use strict";
const { writeFileSync } = require("node:fs");
const http = require("node:http");
const { inspect } = require("node:util");
const vscode = require("vscode");

const PORT_FILE_VARIABLE = "HOT_MATRIX_PORT_FILE";
const TOKEN_VARIABLE = "HOT_MATRIX_TOKEN";
const TOKEN_HEADER = "x-hot-matrix-token";
const LOOPBACK = "127.0.0.1";
const SUCCEEDED = 200;
const FORBIDDEN = 403;
const FAILED = 500;

const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;

/**
 * @param {object} parts
 * @param {import("node:http").IncomingMessage} parts.request
 * @param {import("node:http").ServerResponse} parts.response
 */
async function answer({ request, response }) {
  if (request.headers[TOKEN_HEADER] !== process.env[TOKEN_VARIABLE]) {
    response.writeHead(FORBIDDEN).end();
    return;
  }

  const chunks = [];
  for await (const chunk of request) {
    chunks.push(chunk);
  }

  try {
    const run = new AsyncFunction("vscode", "require", Buffer.concat(chunks).toString());
    response.writeHead(SUCCEEDED).end(JSON.stringify({ value: await run(vscode, require) }));
  } catch (error) {
    response.writeHead(FAILED).end(inspect(error));
  }
}

/** @param {import("vscode").ExtensionContext} context */
function activate(context) {
  const server = http.createServer((request, response) => {
    answer({
      request,
      response
    }).catch(error => console.error(error));
  });
  server.listen(0, LOOPBACK, () => {
    const address = server.address();
    const file = process.env[PORT_FILE_VARIABLE];
    if (file && typeof address === "object" && address) {
      writeFileSync(file, String(address.port));
    }
  });
  context.subscriptions.push({ dispose: () => server.close() });
}

module.exports = { activate };
