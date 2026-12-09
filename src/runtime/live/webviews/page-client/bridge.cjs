// @ts-check
// Serves an open page what the new version of its extension lets it load and its document does not: files in a local
// root added since, a mapped port, a source its new policy names. Only those, each read by the extension host itself
"use strict";

/** @typedef {import("vscode").Webview} Webview */
/** @typedef {import("vscode").WebviewOptions} Options */
/**
 * @typedef {object} Route
 * @property {string} prefix  How the addresses it serves begin
 * @property {import("vscode").Uri} [root]  The folder they name files of
 * @property {string} [target]  The address that takes the prefix's place
 */

const TYPES = /** @type {Record<string, string>} */ ({
  css: "text/css",
  js: "text/javascript",
  mjs: "text/javascript",
  json: "application/json",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  woff2: "font/woff2",
  wasm: "application/wasm"
});
/** The statuses a route answers with itself. */
const Status = Object.freeze(
  /** @type {const} */ ({
    OK: 200,
    UNAUTHORIZED: 401
  })
);
const ORIGIN = /\bhttps?:\/\/[^\s;'"*]+/gu;

/** @param {string} path */
function folderOf(path) {
  return `${path.replace(/\/+$/u, "")}/`;
}

/**
 * The routes for what `next` asks of an open page that `current` does not give it.
 * @param {{ webview: Webview, next: Options, current: Options, policies: [string, string] }} parts
 *   `policies` are the open document's and the new page's
 * @returns {Route[]}
 */
function routesFor({ webview, next, current, policies: [shown, asked] }) {
  const held = (current.localResourceRoots ?? []).map(root => folderOf(String(root)));
  const roots = (next.localResourceRoots ?? []).filter(
    root => !held.some(has => folderOf(String(root)).startsWith(has))
  );
  const files = roots.map(root => ({
    prefix: folderOf(String(webview.asWebviewUri(root))),
    root
  }));
  const mapped = JSON.stringify(current.portMapping ?? []);
  const ports = JSON.stringify(next.portMapping ?? []) === mapped ? [] : (next.portMapping ?? []);
  const mappings = ports.flatMap(({ webviewPort, extensionHostPort }) =>
    ["localhost", "127.0.0.1"].map(name => ({
      prefix: `http://${name}:${webviewPort}/`,
      target: `http://localhost:${extensionHostPort}/`
    }))
  );
  const known = new Set(shown.match(ORIGIN));
  const origins = [...new Set(asked.match(ORIGIN))].filter(origin => !known.has(origin));
  return [
    ...files,
    ...mappings,
    ...origins.map(origin => ({
      prefix: folderOf(origin),
      target: folderOf(origin)
    }))
  ];
}

/**
 * What a route answers a page's request with.
 * @param {{ vscode: any, route: Route, request: any }} parts
 */
async function serve({ vscode, route, request }) {
  const rest = String(request.url).slice(route.prefix.length);
  const { root, target } = route;
  if (root) {
    const [path = ""] = rest.split(/[?#]/u);
    const file = vscode.Uri.joinPath(root, ...path.split("/").map(decodeURIComponent));
    // `joinPath` resolves `..`, which may not leave the root
    if (!file.path.startsWith(folderOf(root.path))) {
      return { status: Status.UNAUTHORIZED };
    }

    const body = await vscode.workspace.fs.readFile(file);
    const type = TYPES[path.split(".").pop() ?? ""] ?? "application/octet-stream";
    return {
      status: Status.OK,
      headers: [["content-type", type]],
      body: body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength)
    };
  }

  const response = await fetch(`${target}${rest}`, {
    method: request.method ?? "GET",
    headers: request.headers ?? [],
    ...(request.body && {
      body: request.body
    })
  });
  return {
    status: response.status,
    headers: [...response.headers],
    body: await response.arrayBuffer()
  };
}

/**
 * @param {{ vscode: any, key: string, routesOf: (webview: Webview) => Route[], webview: Webview, message: any }} parts
 */
async function answer({ vscode, key, routesOf, webview, message }) {
  const request = message?.[key];
  const isAsked = typeof request?.url === "string";
  if (!isAsked) {
    return;
  }

  const route = routesOf(webview).find(({ prefix }) => request.url.startsWith(new URL(prefix).href));
  let response;
  try {
    response = route
      ? await serve({
          vscode,
          route,
          request
        })
      : { status: Status.UNAUTHORIZED };
  } catch (error) {
    response = { error: String(Object(error).message ?? error) };
  }

  await webview.postMessage({
    [key]: {
      response: {
        id: request.id,
        ...response
      }
    }
  });
}

module.exports = {
  routesFor,
  answer
};
