// Serves an open page what the new version of its extension lets it load and its document does not: files in a local
// root added since, a mapped port, a source its new policy names. Only those, each read by the extension host itself

import type { Uri, Webview, WebviewOptions } from "vscode";

import { lazyGuard } from "#runtime/shared/zod/guard.ts";
import { isObject } from "#runtime/shared/zod/shapes.ts";

type Options = WebviewOptions;
/** What serves the addresses that begin one way. */
export interface Route {
  /** How the addresses it serves begin */
  prefix: string;
  /** The folder they name files of */
  root?: Uri;
  /** The address that takes the prefix's place */
  target?: string;
}

const TYPES: Record<string, string> = {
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
};
/** The statuses a route answers with itself. */
const Status = Object.freeze({
  OK: 200,
  UNAUTHORIZED: 401
} as const);
/** What a page asks the host to load for it. */
const isRequest = lazyGuard(z =>
  z.object({
    url: z.string(),
    id: z.unknown(),
    method: z.optional(z.string()),
    headers: z.optional(z.custom<[string, string][]>(value => Array.isArray(value))),
    body: z.optional(z.custom<ArrayBuffer>())
  })
);

interface PageRequest {
  url: string;
  id?: unknown;
  method?: string | undefined;
  headers?: [string, string][] | undefined;
  body?: ArrayBuffer | undefined;
}

/** What serving a file of a local root takes of `vscode`. */
type FilesHost = Partial<Record<"Uri" | "workspace", unknown>>;

/** VS Code's URI class, as far as a file in a root is named. */
const isUriClass = lazyGuard(z =>
  z.custom<{ joinPath(base: Uri, ...segments: string[]): Uri }>(
    value => (typeof value === "function" || typeof value === "object") && value !== null && "joinPath" in value
  )
);

const isFilesWorkspace = lazyGuard(z =>
  z.custom<{
    fs: { readFile(uri: Uri): PromiseLike<Uint8Array> };
  }>(value => typeof value === "object" && value !== null && "fs" in value)
);

const ORIGIN = /\bhttps?:\/\/[^\s;'"*]+/gu;

function folderOf(path: string) {
  return `${path.replace(/\/+$/u, "")}/`;
}

/**
 * The routes for what `next` asks of an open page that `current` does not give it.
 * @param parts - `policies` are the open document's and the new page's
 */
export function routesFor({
  webview,
  next,
  current,
  policies: [shown, asked]
}: {
  webview: Webview;
  next: Options;
  current: Options;
  policies: [string, string];
}) {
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

/** What a route answers a page's request with. */
async function serve({ vscode, route, request }: { vscode: FilesHost; route: Route; request: PageRequest }) {
  const rest = request.url.slice(route.prefix.length);
  const { root, target } = route;
  if (root) {
    const [path = ""] = rest.split(/[?#]/u);
    const { Uri: uris, workspace } = vscode;
    const canRead = isUriClass(uris) && isFilesWorkspace(workspace);
    if (!canRead) {
      throw new Error("VS Code gives no way to read the file");
    }

    const file = uris.joinPath(root, ...path.split("/").map(decodeURIComponent));
    // `joinPath` resolves `..`, which may not leave the root
    if (!file.path.startsWith(folderOf(root.path))) {
      return { status: Status.UNAUTHORIZED };
    }

    const body = await workspace.fs.readFile(file);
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

/** Answers a page's request for what its document may not load itself. */
export async function answer({
  vscode,
  key,
  routesOf,
  webview,
  message
}: {
  vscode: FilesHost;
  key: string;
  routesOf: (webview: Webview) => Route[];
  webview: Webview;
  message: unknown;
}) {
  const request = isObject(message) ? message[key] : undefined;
  if (!isRequest(request)) {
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
    response = { error: String(error instanceof Error ? error.message : error) };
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
