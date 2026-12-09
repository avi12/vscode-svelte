// What one generation answers a device page's requests with
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";

import { HttpStatus } from "#shared/http.ts";
import { PAGES_OUT_FOLDER } from "#shared/protocol.ts";
import { publish } from "#web/core/channel.ts";
import type { EditorHost } from "#web/core/host.ts";
import { HttpMethod } from "#web/core/http-method.ts";
import { decodeMessage, DevicePath } from "#web/page/wire.ts";

import { permissionsPolicy } from "./features.ts";
import type { DeviceFeature } from "./features.ts";
import type { DeviceServer } from "./server.ts";

/** The path, below the page's, of the built pages and public files. */
export const FILES_PATH = "files";
/** The most one message of a page may hold. */
const BODY_LIMIT_BYTES = 67_108_864;

const CONTENT_TYPES: Record<string, string> = {
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".html": "text/html; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".wasm": "application/wasm",
  ".mp3": "audio/mpeg",
  ".mp4": "video/mp4"
};

/** What a generation serves a page with. */
interface PageRequests {
  entry: DeviceServer;
  host: Pick<EditorHost, "files" | "joinExtensionUri">;
  allow: readonly DeviceFeature[];
  /** The page's document. */
  shell(): string;
  /** The origins the page is opened at: the server's own, and the forwarded one of a remote window. */
  origins: readonly string[];
}

interface Exchange extends PageRequests {
  request: IncomingMessage;
  response: ServerResponse;
}

function end({ response, status }: { response: ServerResponse; status: number }) {
  response.writeHead(status).end();
}

function openStream({ entry, response }: Exchange) {
  response.writeHead(HttpStatus.OK, { "Content-Type": "text/event-stream" });
  response.write(":\n\n");
  entry.clients.add(response);
  response.on("close", () => entry.clients.delete(response));
}

async function receive({ entry, request, response, origins }: Exchange) {
  // Another site's page can post here, but not under this page's origin
  if (!origins.includes(request.headers.origin ?? "")) {
    end({
      response,
      status: HttpStatus.FORBIDDEN
    });
    return;
  }

  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of request) {
    const data = Buffer.from(chunk);
    length += data.length;

    if (length > BODY_LIMIT_BYTES) {
      end({
        response,
        status: HttpStatus.TOO_LARGE
      });
      return;
    }

    chunks.push(data);
  }

  const message = decodeMessage(Buffer.concat(chunks).toString("utf8"));
  end({
    response,
    status: HttpStatus.NO_CONTENT
  });
  publish({
    channel: entry.incoming,
    args: [message]
  });
}

async function sendFile({ host, response, file }: Exchange & { file: string }) {
  const segments = file.split("/");
  if (segments.some(segment => segment === "" || segment === "." || segment === ".." || /[\\%:]/.test(segment))) {
    end({
      response,
      status: HttpStatus.NOT_FOUND
    });
    return;
  }

  const data = await host.files.read(host.joinExtensionUri(`${PAGES_OUT_FOLDER}/${file}`));
  response.writeHead(HttpStatus.OK, {
    "Content-Type": CONTENT_TYPES[path.posix.extname(file)] ?? "application/octet-stream"
  });
  response.end(data);
}

async function route(exchange: Exchange) {
  const { entry, request, response, origins, shell } = exchange;
  // A name that resolves to this machine reaches the server, but not under its address
  const isKnownHost = origins.some(origin => new URL(origin).host === request.headers.host);
  if (!isKnownHost) {
    end({
      response,
      status: HttpStatus.FORBIDDEN
    });
    return;
  }

  const [pathname = ""] = (request.url ?? "").split("?");
  const prefix = `/${entry.token}/`;
  const rest = pathname.startsWith(prefix) ? pathname.slice(prefix.length) : undefined;
  const isMessage = request.method === HttpMethod.POST && rest === DevicePath.MESSAGES;
  if (isMessage) {
    await receive(exchange);
  } else if (request.method !== HttpMethod.GET || rest === undefined) {
    end({
      response,
      status: HttpStatus.NOT_FOUND
    });
  } else if (rest === "") {
    response.writeHead(HttpStatus.OK, { "Content-Type": CONTENT_TYPES[".html"] });
    response.end(shell());
  } else if (rest === DevicePath.EVENTS) {
    openStream(exchange);
  } else if (rest.startsWith(`${FILES_PATH}/`)) {
    await sendFile({
      ...exchange,
      file: rest.slice(FILES_PATH.length + 1)
    });
  } else {
    end({
      response,
      status: HttpStatus.NOT_FOUND
    });
  }
}

/** The `handle` of a page's server. */
export function answerWith(requests: PageRequests) {
  const policy = permissionsPolicy(requests.allow);
  return (request: IncomingMessage, response: ServerResponse) => {
    response.setHeader("Permissions-Policy", policy);
    response.setHeader("Content-Security-Policy", "frame-ancestors 'none'");
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("Referrer-Policy", "no-referrer");
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    route({
      ...requests,
      request,
      response
    }).catch(() => {
      // A missing file, or a body that is no message
      if (!response.headersSent) {
        end({
          response,
          status: HttpStatus.BAD_REQUEST
        });
      }
    });
  };
}
