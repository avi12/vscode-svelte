import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { TestContext } from "node:test";

import type { Uri, Webview, WebviewOptions } from "vscode";

import { DEV_ORIGIN_GLOBAL, PAGES_OUT_FOLDER, PUBLIC_BASE_META } from "#shared/protocol.ts";
import { fakeUri } from "#testing/window/fake-uri.ts";
import { useFakeVscode } from "#testing/window/fake-vscode-module.ts";

useFakeVscode();
const { devPageHtml, pageHtml, pageOptions, publicUrl, showPage } = await import("./webview.ts");

const CSP_SOURCE = "https://file+.vscode-resource.vscode-cdn.net";

const PAGE = {
  origin: "http://localhost:5000",
  page: "counter",
  cspSource: CSP_SOURCE
};

/** A webview as far as a shown page uses one; it keeps the one message listener it is given. */
class FakeWebview implements Webview {
  readonly cspSource = CSP_SOURCE;
  options: WebviewOptions = {};
  html = "";
  listener: ((message: unknown) => void) | undefined;

  onDidReceiveMessage(listener: (message: unknown) => void) {
    this.listener = listener;
    return {
      dispose: () => {
        this.listener = undefined;
      }
    };
  }

  asWebviewUri(uri: Uri) {
    return fakeUri({
      filePath: uri.path,
      prefix: "webview:"
    });
  }

  async postMessage() {
    return true;
  }
}

/** The globals, where the development loader tells the host where its webviews are served. */
const GLOBALS: Record<string, unknown> = globalThis;

/** An extension folder for a test. */
interface ExtensionFolder {
  context: TestContext;
  /** The built pages' files in it. */
  files?: readonly string[];
}

/** An extension folder, with the built pages' files given. */
function extensionFolder({ context, files = [] }: ExtensionFolder) {
  const root = mkdtempSync(path.join(tmpdir(), "vscode-svelte-webview-"));
  context.after(() =>
    rmSync(root, {
      recursive: true,
      force: true
    })
  );
  mkdirSync(path.join(root, PAGES_OUT_FOLDER), { recursive: true });
  for (const file of files) {
    writeFileSync(path.join(root, PAGES_OUT_FOLDER, file), "");
  }
  const uri = fakeUri({ filePath: `/${root.replaceAll("\\", "/")}`.replace(/^\/\//, "/") });
  return {
    uri,
    pages: `webview:${uri.path}/${PAGES_OUT_FOLDER}`
  };
}

test("the page shell is identical for equal inputs, so a host swap keeps the page alive", () => {
  assert.equal(devPageHtml(PAGE), devPageHtml({ ...PAGE }));
  assert.doesNotMatch(devPageHtml(PAGE), /nonce/);
});

test("the color scheme of both page kinds follows the theme, from the body and under every rule of the page", context => {
  const { uri } = extensionFolder({
    context,
    files: ["counter.js", "counter.css"]
  });
  const built = pageHtml({
    webview: new FakeWebview(),
    extensionUri: uri,
    page: PAGE.page
  });
  for (const html of [devPageHtml(PAGE), built]) {
    assert.match(html, /@layer [\w-]+\{body\{color-scheme:light\}body:is\(\.vscode-dark,[^{]+\{color-scheme:dark\}\}/u);
    // On the root it would paint the page opaque over the view's background
    assert.doesNotMatch(html, /(?::root|html)[^{>]*\{color-scheme/u);
    // The first layer of a page is its lowest
    assert.ok(!html.includes("<link") || html.indexOf("<style>") < html.indexOf("<link"));
  }
});

test("the policy and the script of a development page name one origin, whichever the port", () => {
  for (const origin of ["http://localhost:5391", "http://localhost:5392"]) {
    const html = devPageHtml({
      ...PAGE,
      origin
    });
    const origins = new Set(html.match(/http:\/\/localhost:\d+/gu));
    assert.deepEqual([...origins], [origin]);
    assert.match(html, new RegExp(`script-src [^;"]*${origin}`, "u"));
    assert.ok(html.includes(`<script type="module" src="${origin}/counter/`));
  }
});

test("under the development loader, a page loads from the development server", context => {
  GLOBALS[DEV_ORIGIN_GLOBAL] = PAGE.origin;
  context.after(() => delete GLOBALS[DEV_ORIGIN_GLOBAL]);
  const { uri } = extensionFolder({ context });
  assert.equal(
    pageHtml({
      webview: new FakeWebview(),
      extensionUri: uri,
      page: PAGE.page
    }),
    devPageHtml(PAGE)
  );
});

test("a built page loads its script with a fresh nonce under a strict policy", context => {
  const { uri, pages } = extensionFolder({
    context,
    files: ["counter.js", "counter.css"]
  });
  const html = pageHtml({
    webview: new FakeWebview(),
    extensionUri: uri,
    page: "counter"
  });
  const nonce = /<script type="module" nonce="([^"]+)" src="([^"]+)"><\/script>/.exec(html);
  assert.ok(nonce);
  assert.equal(nonce[2], `${pages}/counter.js`);
  const policy = /content="([^"]+)"/.exec(html)?.[1];
  assert.equal(
    policy,
    [
      "default-src 'none'",
      `script-src 'nonce-${nonce[1]}' ${CSP_SOURCE} 'wasm-unsafe-eval'`,
      `style-src ${CSP_SOURCE} 'unsafe-inline'`,
      `img-src ${CSP_SOURCE} data: blob:`,
      `font-src ${CSP_SOURCE} data:`,
      `media-src ${CSP_SOURCE} data: blob:`,
      `worker-src ${CSP_SOURCE} blob:`,
      `connect-src ${CSP_SOURCE} data:`
    ].join("; ")
  );
  assert.ok(html.includes(`<link rel="stylesheet" href="${pages}/counter.css">`));
  assert.match(html, /<div id="app"><\/div>/);
  assert.ok(html.includes(`<meta name="${PUBLIC_BASE_META}" content="${pages}/">`));
  assert.notEqual(
    pageHtml({
      webview: new FakeWebview(),
      extensionUri: uri,
      page: "counter"
    }),
    html
  );
});

test("a built page without styles links no stylesheet", context => {
  const { uri } = extensionFolder({
    context,
    files: ["plain.js"]
  });
  assert.doesNotMatch(
    pageHtml({
      webview: new FakeWebview(),
      extensionUri: uri,
      page: "plain"
    }),
    /<link/
  );
});

test("a page may run scripts and load only the built pages", context => {
  const { uri } = extensionFolder({ context });
  const options = pageOptions(uri);
  assert.equal(options.enableScripts, true);
  assert.deepEqual(
    options.localResourceRoots?.map(root => root.path),
    [`${uri.path}/${PAGES_OUT_FOLDER}`]
  );
});

function isGreeting(value: unknown): value is "hello" {
  return value === "hello";
}

test("a shown page gets its options and shell, and only valid messages reach the host", context => {
  const { uri } = extensionFolder({
    context,
    files: ["counter.js"]
  });
  const webview = new FakeWebview();
  const received: string[] = [];
  const subscription = showPage({
    webview,
    extensionUri: uri,
    page: "counter",
    isMessage: isGreeting,
    onMessage: message => received.push(message)
  });
  assert.deepEqual(webview.options, pageOptions(uri));
  assert.match(webview.html, /counter\.js/);
  webview.listener?.("hello");
  webview.listener?.({ type: "hello" });
  subscription.dispose();
  assert.deepEqual(received, ["hello"]);
  assert.equal(webview.listener, undefined);
});

test("a public file loads from beside the built pages, and from the development server", context => {
  const { uri, pages } = extensionFolder({ context });
  const file = {
    webview: new FakeWebview(),
    extensionUri: uri,
    file: "/icons/a b.svg"
  };
  assert.equal(publicUrl(file), `${pages}/icons/a b.svg`);
  GLOBALS[DEV_ORIGIN_GLOBAL] = PAGE.origin;
  context.after(() => delete GLOBALS[DEV_ORIGIN_GLOBAL]);
  assert.equal(publicUrl(file), `${PAGE.origin}/icons/a%20b.svg`);
});

test("showPage keeps window messages from the extension and ends both with its subscription", () => {
  const webview = new FakeWebview();
  const seen: unknown[] = [];
  const subscription = showPage({
    webview,
    extensionUri: fakeUri({ filePath: "/extension" }),
    page: "counter",
    isMessage: (value: unknown): value is unknown => value !== undefined,
    onMessage: message => seen.push(message)
  });
  webview.listener?.({
    vscodeSvelteWindow: {
      kind: "nonsense"
    }
  });
  webview.listener?.("own");
  assert.deepEqual(seen, ["own"]);
  subscription.dispose();
  assert.equal(webview.listener, undefined);
});

test("a caller's sources reach the built and the development policy, which both let the page fetch its resources", context => {
  const { uri } = extensionFolder({ context });
  const page = {
    webview: new FakeWebview(),
    extensionUri: uri,
    page: "counter",
    csp: {
      connect: ["wss://api.example.com"],
      frame: ["https://example.com"]
    }
  };
  const built = pageHtml(page);
  GLOBALS[DEV_ORIGIN_GLOBAL] = PAGE.origin;
  context.after(() => delete GLOBALS[DEV_ORIGIN_GLOBAL]);
  const served = pageHtml(page);
  assert.ok(built.includes(`connect-src ${CSP_SOURCE} data: wss://api.example.com; frame-src https://example.com`));
  // Any network source is allowed from the start, so an edited list needs no new document
  assert.ok(served.includes(`connect-src ${PAGE.origin} ${CSP_SOURCE} data: https: http: wss: ws:`));
  assert.ok(served.includes("frame-src https: http:;"));
  assert.ok(served.includes('content="connect-src wss://api.example.com; frame-src https://example.com"'));
});
