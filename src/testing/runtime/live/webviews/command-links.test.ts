// `command:` links that name the extension, under dev: in the HTML as written, at the click, and in `MarkdownString`
import assert from "node:assert/strict";
import { test } from "node:test";
import type { TestContext } from "node:test";

import { noteCompanions } from "#runtime/companions/manifest/documented-ids.ts";
import { createCommandLinks, createLinkCommands } from "#runtime/live/webviews/command-links.ts";
import { createMarkdownString } from "#runtime/live/webviews/markdown-string.ts";
import { createShownPages } from "#runtime/live/webviews/shown-pages.ts";
import { createStore } from "#runtime/swap/kernel.ts";
import { HOST_SWAP_MESSAGE } from "#shared/protocol.ts";
import { routeCommandLinks } from "#webview/command-links.ts";

const WALKTHROUGH = "workbench.action.openWalkthrough";
const LINK = `command:${WALKTHROUGH}?%22me.sample%23intro%22`;
const HTML = `<html><head></head><body><a href="${LINK}">Open</a></body></html>`;

function companion(revision: string) {
  noteCompanions({
    id: "me.sample",
    extensions: [
      {
        id: `me.sample-hot-walkthroughs-${revision}`,
        kinds: ["walkthroughs"]
      }
    ]
  });
}

function host({ isAllowing = true } = {}) {
  const run: unknown[][] = [];
  const listeners: ((message: unknown) => void)[] = [];
  const webview = {
    html: "",
    options: {
      enableCommandUris: isAllowing
    },
    onDidReceiveMessage: (listener: (message: unknown) => void) => listeners.push(listener)
  };
  const vscode = {
    commands: {
      executeCommand: async (...args: unknown[]) => run.push(args)
    }
  };
  const store = createStore();
  const pages = createShownPages({
    store,
    links: createCommandLinks({
      vscode,
      swapMessage: HOST_SWAP_MESSAGE,
      store
    })
  });
  return {
    run,
    listeners,
    webview: Object(webview),
    pages
  };
}

/** Stands a document in whose shell has what the webview's HTML says; returns what a click on a link does. */
function pageOf({ context, html }: { context: TestContext; html: string }) {
  const content = /<meta name="[^"]*" content="([^"]*)">/u.exec(html)?.[1];
  const target = new EventTarget();
  const globals: Record<string, unknown> = globalThis;
  globals["document"] = Object.assign(target, {
    querySelector: () => (content === undefined ? null : { getAttribute: () => content })
  });
  context.after(() => delete globals["document"]);
  const posted: unknown[] = [];
  routeCommandLinks(message => posted.push(message));
  return (href: string) => {
    const event = new Event("click", { cancelable: true });
    event.composedPath = () => [Object.assign(new EventTarget(), { getAttribute: () => href })];
    target.dispatchEvent(event);
    return {
      posted,
      isTaken: event.defaultPrevented
    };
  };
}

test("a link a page renders reaches the companion there is at the click, across swaps", context => {
  companion("1");
  const { pages, webview, listeners, run } = host();
  pages.writeHtml(webview, HTML);
  assert.match(webview.html, /walkthroughs-1%23intro/);

  const click = pageOf({
    context,
    html: webview.html
  });
  assert.equal(click("command:sample.run?%221%22").isTaken, false);
  const { posted, isTaken } = click(LINK);
  assert.ok(isTaken);

  companion("2");
  // A new version takes the webview over: its page stays, and one listener serves it
  pages.hold(webview, "view");
  pages.writeHtml(webview, HTML);
  assert.match(webview.html, /walkthroughs-1%23intro/);
  assert.equal(listeners.length, 1);
  listeners[0]?.(posted[0]);
  assert.deepEqual(run, [[WALKTHROUGH, "me.sample-hot-walkthroughs-2#intro"]]);
});

test("a webview that allows no command links gets no route and runs none", context => {
  companion("1");
  const { pages, webview, listeners } = host({ isAllowing: false });
  pages.writeHtml(webview, HTML);
  assert.equal(listeners.length, 0);
  const click = pageOf({
    context,
    html: webview.html
  });
  assert.equal(click(LINK).isTaken, false);
});

type Trust = boolean | { enabledCommands: string[] };

class Markdown {
  #value: string;
  #isTrusted: Trust = false;
  constructor(value = "") {
    this.#value = value;
  }
  get value() {
    return this.#value;
  }
  set value(value: string) {
    this.#value = value;
  }
  get isTrusted() {
    return this.#isTrusted;
  }
  set isTrusted(value: Trust) {
    this.#isTrusted = value;
  }
  appendMarkdown(value: string) {
    this.#value += value;
    return this;
  }
}

/** The runtime's `MarkdownString`, and VS Code's commands behind it. */
function markdownHost() {
  const ran: unknown[][] = [];
  const registered = new Map<string, (...args: unknown[]) => unknown>();
  const links = createLinkCommands({
    vscode: {
      commands: {
        executeCommand: async (...args: unknown[]) => ran.push(args),
        registerCommand(id: string, run: (...args: unknown[]) => unknown) {
          assert.ok(!registered.has(id));
          registered.set(id, run);
          return { dispose: () => registered.delete(id) };
        }
      }
    },
    ownId: () => "me.sample"
  });
  /** Clicks the link of the text's `[label]`, as VS Code reads it. */
  function click({ text, label }: { text: string; label: string }) {
    const [, command = "", query = ""] =
      new RegExp(`\\[${label}\\]\\(command:([^?]+)\\?([^)]+)\\)`, "u").exec(text) ?? [];
    registered.get(command)?.(JSON.parse(decodeURIComponent(query)));
    return command;
  }
  return {
    links,
    ran,
    registered,
    click,
    wrapped: createMarkdownString({
      base: Markdown,
      links
    })
  };
}

test("a MarkdownString's link reaches the companion there is at the click, and it stays VS Code's class", () => {
  companion("1");
  const { wrapped, click, ran, registered, links } = markdownHost();
  const text = new wrapped(`[a](${LINK})`);
  text.appendMarkdown(`[b](${LINK})`);
  const other = new wrapped();
  other.value = `[c](${LINK})`;
  companion("2");
  click({
    text: text.value,
    label: "a"
  });
  click({
    text: text.value,
    label: "b"
  });
  click({
    text: other.value,
    label: "c"
  });
  const opened = [WALKTHROUGH, "me.sample-hot-walkthroughs-2#intro"];
  assert.deepEqual(ran, [opened, opened, opened]);
  assert.equal(registered.size, 1);
  assert.ok(text instanceof Markdown && text instanceof wrapped);
  assert.ok(new Markdown() instanceof wrapped);
  links.dispose();
  assert.equal(registered.size, 0);
});

test("a MarkdownString that trusts only some commands trusts the same ones' links", () => {
  companion("1");
  const { wrapped, click } = markdownHost();
  const text = new wrapped(`[a](${LINK})`);
  text.isTrusted = { enabledCommands: [WALKTHROUGH] };
  const command = click({
    text: text.value,
    label: "a"
  });
  assert.deepEqual(text.isTrusted.enabledCommands, [WALKTHROUGH, command]);
  text.isTrusted = { enabledCommands: ["sample.run"] };
  assert.deepEqual(text.isTrusted.enabledCommands, ["sample.run"]);
  text.isTrusted = true;
  assert.equal(text.isTrusted, true);
});

test("a development page sends every command link, and the options set last decide", context => {
  const ran: unknown[][] = [];
  let enabled: boolean | string[] = false;
  const shown = new Map<string, (message: unknown) => void>();
  const write = createCommandLinks({
    vscode: {
      commands: {
        executeCommand: (...args: unknown[]) => ran.push(args)
      }
    },
    swapMessage: HOST_SWAP_MESSAGE,
    shell: "<meta name=shell>",
    optionsOf: () => ({ enableCommandUris: enabled })
  });
  const webview: Parameters<typeof write>[0] = Object({
    options: {},
    onDidReceiveMessage: (listener: (message: unknown) => void) => shown.set("page", listener)
  });
  const html = write(webview, "<head></head><meta name=shell>");
  context.after(() => shown.clear());
  assert.ok(html.includes(`content="${HOST_SWAP_MESSAGE}/link *"`));

  const link = `command:other.run?${encodeURIComponent('["one"]')}`;
  shown.get("page")?.({ [`${HOST_SWAP_MESSAGE}/link`]: link });
  assert.equal(ran.length, 0);
  enabled = ["other.run"];
  shown.get("page")?.({ [`${HOST_SWAP_MESSAGE}/link`]: link });
  assert.deepEqual(ran, [["other.run", "one"]]);
});
