// A swap takes an open page to its new version in place: the document stays, and what it lacks is told or served

import assert from "node:assert/strict";
import { test } from "node:test";

import type * as vscode from "vscode";

import { answer, routesFor } from "#runtime/live/webviews/page-client/bridge.cjs";
import { createPageClients } from "#runtime/live/webviews/page-client/clients.cjs";
import { withClient } from "#runtime/live/webviews/page-client/inject.cjs";
import { originOf, pinOrigin, PUBLIC_BASE_META } from "#runtime/live/webviews/pin-origin.cjs";
import { createShownPages } from "#runtime/live/webviews/shown-pages.cjs";
import { PUBLIC_BASE_META as PROTOCOL_BASE_META } from "#shared/protocol.ts";
import { fakeUri } from "#testing/window/fake-uri.ts";
import { useFakeVscode } from "#testing/window/fake-vscode-module.ts";

useFakeVscode();
const { devPageHtml } = await import("#webview/webview.ts");

const MESSAGE = "liveSwap";
const KEY = `${MESSAGE}/page`;
const SETTINGS = {
  key: KEY,
  nonce: "dev",
  scripts: true,
  forms: true,
  find: false
};

/** What the client is told, or a request answered. */
interface Posted {
  from?: string;
  to?: string;
  options?: { scripts: boolean };
  response?: { status: number };
}

/** Whether a webview stand-in has what these tests use of one. */
function isWebview(value: unknown): value is vscode.Webview {
  return typeof value === "object" && value !== null && "postMessage" in value;
}

/** A webview that notes each document it is given and each message. */
function fakeWebview() {
  const loads: string[] = [];
  const posted: Posted[] = [];
  const set: vscode.WebviewOptions[] = [];
  let html = "";
  let options: vscode.WebviewOptions = {};
  const webview = {
    get html() {
      return html;
    },
    set html(next: string) {
      html = next;
      loads.push(next);
    },
    get options() {
      return options;
    },
    set options(next: vscode.WebviewOptions) {
      options = next;
      set.push(next);
    },
    postMessage(message: Record<string, Posted>) {
      posted.push(message[KEY] ?? {});
      return Promise.resolve(true);
    },
    onDidReceiveMessage: () => ({ dispose() {} }),
    asWebviewUri: (uri: vscode.Uri) => `https://file.example${uri.path}`
  };
  assert.ok(isWebview(webview));
  return {
    webview,
    loads,
    posted,
    set
  };
}

function setUp() {
  const lines: string[] = [];
  function note(line: string) {
    lines.push(line);
  }
  const pages = createShownPages({
    note,
    client: createPageClients({
      vscode: {},
      swapMessage: MESSAGE,
      note
    })
  });
  return {
    pages,
    lines,
    ...fakeWebview()
  };
}

test("an open page is told its new version instead of loading it", () => {
  const { pages, webview, lines, loads, posted, set } = setUp();
  pages.writeHtml(webview, "<p>one</p>");
  pages.hold(webview, "view");
  pages.writeOptions(webview, { enableScripts: true });
  pages.writeHtml(webview, "<p>two</p>");
  assert.equal(loads.length, 1);
  assert.equal(set.length, 1);
  assert.equal(lines.length, 0);
  const [update] = posted;
  assert.deepEqual([update?.from, update?.to], ["<p>one</p>", "<p>two</p>"]);
  assert.equal(update?.options?.scripts, true);
  assert.equal(pages.readHtml(webview), "<p>two</p>");
  // The same page written again loads nothing
  pages.writeHtml(webview, "<p>two</p>");
  assert.equal(loads.length, 1);
});

test("a webview whose code leaves scripts off is given them, and only the client's may run", () => {
  const { pages, webview, loads } = setUp();
  pages.writeHtml(webview, "<p></p>");
  assert.equal(webview.options.enableScripts, true);
  assert.equal(pages.readOptions(webview).enableScripts, undefined);
  assert.match(loads[0] ?? "", /<meta http-equiv="Content-Security-Policy" content="script-src 'nonce-\w+'">/u);
});

test("a hidden page that is discarded gets the new version as its document", () => {
  const { pages, webview, loads } = setUp();
  pages.writeHtml(webview, "<p>one</p>");
  pages.hold(webview, "view");
  pages.writeHtml(webview, "<p>two</p>");
  pages.discard(webview);
  assert.equal(loads.length, 2);
  assert.match(loads[1] ?? "", /<p>two<\/p>/u);
});

test("the client goes ahead of the page's policy, which takes its nonce and what is served", () => {
  const policy = "default-src 'none'; script-src 'nonce-theirs'";
  const html = `<!DOCTYPE html><meta http-equiv="Content-Security-Policy" content="${policy}">`;
  const page = withClient({
    html,
    settings: SETTINGS
  });
  assert.ok(page.startsWith("<!DOCTYPE html><script data-vscode-svelte>"));
  assert.match(page, /script-src 'nonce-theirs' 'nonce-dev'/u);
  assert.match(page, /img-src blob:/u);
  // A nonce would end what `'unsafe-inline'` allows
  const inline = withClient({
    html: `<meta http-equiv="Content-Security-Policy" content="script-src 'unsafe-inline'">`,
    settings: SETTINGS
  });
  assert.match(inline, /content="script-src 'unsafe-inline'"/u);
});

test("only a new root, a changed port and a newly named source are served", () => {
  const { webview } = fakeWebview();
  const held = fakeUri({ filePath: "/extension" });
  const routes = routesFor({
    webview,
    current: {
      localResourceRoots: [held]
    },
    next: {
      localResourceRoots: [held, fakeUri({ filePath: "/extension/media" }), fakeUri({ filePath: "/other" })],
      portMapping: [
        {
          webviewPort: 3000,
          extensionHostPort: 4000
        }
      ]
    },
    policies: ["connect-src https://old.test", "connect-src https://old.test https://new.test"]
  });
  assert.deepEqual(
    routes.map(({ prefix }) => prefix),
    ["https://file.example/other/", "http://localhost:3000/", "http://127.0.0.1:3000/", "https://new.test/"]
  );
});

test("a served root's files are read, and nothing outside it", async () => {
  const { webview, posted } = fakeWebview();
  const read: string[] = [];
  const vscodeStandIn = {
    Uri: {
      joinPath: (root: { path: string }, ...parts: string[]) => ({
        path: new URL(parts.join("/"), `file://${root.path}/`).pathname
      })
    },
    workspace: {
      fs: {
        readFile(uri: { path: string }) {
          read.push(uri.path);
          return Promise.resolve(new Uint8Array([1]));
        }
      }
    }
  };
  const route = {
    prefix: "https://file.example/other/",
    root: fakeUri({ filePath: "/other" })
  };
  async function ask(path: string) {
    await answer({
      vscode: vscodeStandIn,
      key: KEY,
      routesOf: () => [route],
      webview,
      message: {
        [KEY]: {
          id: 1,
          url: `${route.prefix}${path}`
        }
      }
    });
    return posted.at(-1)?.response?.status;
  }
  assert.equal(await ask("logo.svg"), 200);
  assert.equal(await ask("%2e%2e/secret"), 401);
  assert.deepEqual(read, ["/other/logo.svg"]);
});

const SHELL = {
  page: "counter",
  cspSource: "https://file.example"
};

test("the shell's base meta is the one the page reads", () => {
  assert.equal(PUBLIC_BASE_META, PROTOCOL_BASE_META);
});

test("a page is pinned to the open document's origin, in its policy and script alike", () => {
  const open = devPageHtml({
    ...SHELL,
    origin: "http://localhost:5391"
  });
  const html = devPageHtml({
    ...SHELL,
    origin: "http://localhost:5392"
  });
  const pinned = pinOrigin({
    open,
    html
  });
  assert.equal(pinned, open);
  assert.equal(originOf(pinned), "http://localhost:5391");
  assert.doesNotMatch(pinned, /5392/u);
  // Nothing to pin to, or nothing to change
  assert.equal(
    pinOrigin({
      open: "<p></p>",
      html
    }),
    html
  );
  assert.equal(
    pinOrigin({
      open,
      html: open
    }),
    open
  );
});

test("an open page stays on its origin through a port change, and a new document takes the new one", () => {
  const { pages, webview, loads, posted } = setUp();
  const old = devPageHtml({
    ...SHELL,
    origin: "http://localhost:5391"
  });
  const moved = devPageHtml({
    ...SHELL,
    origin: "http://localhost:5392"
  });
  pages.writeHtml(webview, old);
  pages.hold(webview, "view");
  pages.writeOptions(webview, { enableScripts: true });
  pages.writeHtml(webview, moved);
  assert.equal(loads.length, 1);
  const [update] = posted;
  assert.ok(update?.to?.includes("http://localhost:5391"));
  assert.doesNotMatch(update?.to ?? "", /5392/u);
  assert.match(webview.html, /5391/u);
  // Hidden and not retained, the page is a new document on the new server
  pages.discard(webview);
  assert.equal(loads.length, 2);
  assert.match(loads[1] ?? "", /http:\/\/localhost:5392/u);
  assert.doesNotMatch(loads[1] ?? "", /5391/u);
});
