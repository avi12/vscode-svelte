// The parity APIs against what the web specifies of each: shape, rejections, events, and undoing
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import * as z from "zod/mini";

import { createGuard } from "#lib/zod-guard.ts";
import { ClipboardMode, installClipboard } from "#web/parity/dom/clipboard.ts";
import { installColorScheme, themeMatches } from "#web/parity/dom/color-scheme.ts";
import { createConfirmAsync, installConfirmAsync } from "#web/parity/dom/confirm.ts";
import { createRelayFetch } from "#web/parity/dom/fetch.ts";
import { installLanguage, toLanguageTag } from "#web/parity/dom/language.ts";
import { installOpen } from "#web/parity/dom/open.ts";
import { installWindowState } from "#web/parity/dom/window-state.ts";
import { ParityMember } from "#web/parity/port.ts";
import { ColorThemeKind } from "#webview/window/schema/names.ts";

import { createFakePort } from "./fake-port.ts";

interface ClickLike {
  button: number;
  defaultPrevented: boolean;
  composedPath(): unknown[];
  preventDefault(): void;
}

const isList = createGuard(z.custom<MediaQueryList>(value => value instanceof EventTarget));

function list(value: unknown) {
  if (!isList(value)) {
    throw new TypeError("Not a media query list");
  }

  return value;
}

const isChange = createGuard(z.object({ matches: z.boolean() }));
const isLanguages = createGuard(z.object({ languages: z.array(z.string()) }));

function readLanguages(navigator: object) {
  if (!isLanguages(navigator)) {
    throw new TypeError("No languages");
  }

  return navigator;
}

const isRelayRequest = createGuard(
  z.object({
    method: z.string(),
    body: z.instanceof(Uint8Array)
  })
);

function blocked() {
  return Promise.reject(new DOMException("blocked", "NotAllowedError"));
}

describe("navigator.clipboard", () => {
  it("serves the text methods from the host where the page has no clipboard", async () => {
    let text = "";
    const { port } = createFakePort({
      [ParityMember.CLIPBOARD_READ]: () => text,
      [ParityMember.CLIPBOARD_WRITE]([value]) {
        text = String(value);
      }
    });
    const navigator: { clipboard?: Partial<Clipboard> } = {};
    const uninstall = installClipboard({
      navigator,
      port
    });
    await navigator.clipboard?.writeText?.("hello");
    assert.equal(await navigator.clipboard?.readText?.(), "hello");
    uninstall();
    assert.equal(navigator.clipboard, undefined);
  });

  it("tries the page's clipboard first and falls back on NotAllowedError only", async () => {
    const { port, calls } = createFakePort({ [ParityMember.CLIPBOARD_READ]: () => "host" });
    const navigator: { clipboard: Partial<Clipboard> } = {
      clipboard: {
        readText: async () => "native"
      }
    };
    installClipboard({
      navigator,
      port
    });
    assert.equal(await navigator.clipboard.readText?.(), "native");
    assert.equal(calls.length, 0);

    const second: { clipboard: Partial<Clipboard> } = {
      clipboard: {
        readText: blocked
      }
    };
    installClipboard({
      navigator: second,
      port
    });
    assert.equal(await second.clipboard.readText?.(), "host");

    const failing: { clipboard: Partial<Clipboard> } = {
      clipboard: {
        async readText() {
          throw new TypeError("other");
        }
      }
    };
    installClipboard({
      navigator: failing,
      port
    });
    await assert.rejects(async () => failing.clipboard.readText?.(), TypeError);
  });

  it("always asks the host in always mode, and puts back the page's own on uninstall", async () => {
    const { port } = createFakePort({ [ParityMember.CLIPBOARD_READ]: () => "host" });
    const native: Partial<Clipboard> = { readText: async () => "native" };
    const navigator = { clipboard: native };
    const uninstall = installClipboard({
      navigator,
      port,
      mode: ClipboardMode.ALWAYS
    });
    assert.equal(await navigator.clipboard.readText?.(), "host");
    uninstall();
    assert.equal(navigator.clipboard, native);
  });

  it("rejects blob reads with NotSupportedError when the page has none", async () => {
    const { port } = createFakePort();
    const navigator: { clipboard?: Partial<Clipboard> } = {};
    installClipboard({
      navigator,
      port
    });
    await assert.rejects(async () => navigator.clipboard?.read?.(), { name: "NotSupportedError" });
  });
});

describe("window.open and links", () => {
  function createScope() {
    const listeners = new Set<(event: ClickLike) => void>();
    const opened: unknown[][] = [];
    const scope = {
      open(...args: unknown[]) {
        opened.push(args);
        return "native";
      },
      location: {
        href: "vscode-webview://abc/index.html"
      },
      document: {
        addEventListener: (_type: "click", listener: (event: ClickLike) => void) => listeners.add(listener),
        removeEventListener: (_type: "click", listener: (event: ClickLike) => void) => listeners.delete(listener)
      }
    };
    return {
      scope,
      opened,
      listeners
    };
  }

  function anchor({ href, target = "" }: { href: string; target?: string }) {
    return {
      localName: "a" as const,
      href,
      target
    };
  }

  it("opens http and https outside the page and answers null; others reach the page's own", () => {
    const { port, calls } = createFakePort({ [ParityMember.OPEN_EXTERNAL]: () => true });
    const { scope, opened } = createScope();
    const original = scope.open;
    const uninstall = installOpen({
      scope,
      port
    });
    assert.equal(scope.open("https://example.com/a"), null);
    assert.equal(scope.open(new URL("http://example.com")), null);
    assert.deepEqual(
      calls.map(({ args }) => args[0]),
      ["https://example.com/a", "http://example.com/"]
    );
    assert.equal(scope.open("about:blank", "_self"), "native");
    assert.equal(scope.open(), "native");
    assert.equal(opened.length, 2);
    uninstall();
    assert.equal(scope.open, original);
  });

  it("opens clicks on external links, and leaves in-page, prevented and non-primary ones", () => {
    const { port, calls } = createFakePort({ [ParityMember.OPEN_EXTERNAL]: () => true });
    const { scope, listeners } = createScope();
    const uninstall = installOpen({
      scope,
      port
    });
    function click(event: { path: unknown[]; button?: number; defaultPrevented?: boolean }) {
      let isPrevented = false;
      for (const listener of listeners) {
        listener({
          button: event.button ?? 0,
          defaultPrevented: event.defaultPrevented ?? false,
          composedPath: () => event.path,
          preventDefault() {
            isPrevented = true;
          }
        });
      }

      return isPrevented;
    }

    assert.equal(click({ path: [{}, anchor({ href: "https://example.com/" })] }), true);
    assert.equal(
      click({
        path: [
          anchor({
            href: "vscode-webview://abc/other.html#x",
            target: "_self"
          })
        ]
      }),
      false
    );
    assert.equal(
      click({
        path: [anchor({ href: "https://example.com/" }), anchor({ href: "https://x.dev/" })],
        defaultPrevented: true
      }),
      false
    );
    assert.equal(
      click({
        path: [anchor({ href: "https://example.com/" })],
        button: 1
      }),
      false
    );
    assert.equal(click({ path: [anchor({ href: "mailto:a@b.c" })] }), false);
    assert.equal(click({ path: [{}] }), false);
    assert.equal(calls.length, 1);
    uninstall();
    assert.equal(listeners.size, 0);
  });
});

describe("confirmAsync", () => {
  it("is true only for the one confirming item of a modal", async () => {
    let answer: string | undefined = "OK";
    const { port, calls } = createFakePort({ [ParityMember.SHOW_WARNING_MESSAGE]: () => answer });
    const confirmAsync = createConfirmAsync(port);
    assert.equal(await confirmAsync("Sure?"), true);
    assert.deepEqual(calls[0]?.args, ["Sure?", { modal: true }, "OK"]);
    answer = undefined;
    assert.equal(await confirmAsync("Sure?"), false);
  });

  it("installs beside the native confirm, which stays", () => {
    const { port } = createFakePort();
    const scope: Record<string, unknown> = { confirm: "native" };
    const uninstall = installConfirmAsync({
      scope,
      port
    });
    assert.equal(typeof scope["confirmAsync"], "function");
    assert.equal(scope["confirm"], "native");
    uninstall();
    assert.equal("confirmAsync" in scope, false);
  });
});

describe("navigator.language", () => {
  it("is the host language as a BCP 47 tag, and languages holds it alone", async () => {
    const { port } = createFakePort({ [ParityMember.LANGUAGE]: () => "zh-cn" });
    const navigator = { language: "en-US" };
    const uninstall = await installLanguage({
      navigator,
      port
    });
    assert.equal(navigator.language, "zh-CN");
    const { languages } = readLanguages(navigator);
    assert.deepEqual(languages, ["zh-CN"]);
    assert.equal(Object.isFrozen(languages), true);
    uninstall();
    assert.equal(navigator.language, "en-US");
    assert.equal("languages" in navigator, false);
  });

  it("keeps what is no tag", () => {
    assert.equal(toLanguageTag("en"), "en");
    assert.equal(toLanguageTag("not a tag!"), "not a tag!");
  });
});

describe("matchMedia", () => {
  it("answers theme queries from VS Code and fires change on a switch", async () => {
    const fake = createFakePort({ [ParityMember.COLOR_THEME]: () => ({ kind: ColorThemeKind.Dark }) });
    const scope = {
      matchMedia: (media: string) => ({
        media,
        native: true
      })
    };
    const uninstall = await installColorScheme({
      scope,
      port: fake.port
    });
    const dark = list(scope.matchMedia("(prefers-color-scheme: dark)"));
    const light = list(scope.matchMedia("( prefers-color-scheme : LIGHT )"));
    const contrast = list(scope.matchMedia("(prefers-contrast: more)"));
    assert.deepEqual([dark.matches, light.matches, contrast.matches], [true, false, false]);
    assert.equal(dark.media, "(prefers-color-scheme: dark)");

    const seen: boolean[] = [];
    dark.addEventListener("change", event => seen.push(isChange(event) && event.matches));
    const viaOnchange: boolean[] = [];
    light.onchange = event => viaOnchange.push(isChange(event) && event.matches);
    fake.emit(ParityMember.COLOR_THEME_CHANGED, { kind: ColorThemeKind.HighContrastLight });
    assert.deepEqual([dark.matches, light.matches, contrast.matches], [false, true, true]);
    assert.deepEqual(seen, [false]);
    assert.deepEqual(viaOnchange, [true]);

    fake.emit(ParityMember.COLOR_THEME_CHANGED, { kind: ColorThemeKind.Light });
    assert.equal(contrast.matches, false);
    assert.deepEqual(seen, [false]);
    uninstall();
    assert.equal(fake.listenerCount(ParityMember.COLOR_THEME_CHANGED), 0);
  });

  it("leaves other queries to the page's own matchMedia", async () => {
    const fake = createFakePort({ [ParityMember.COLOR_THEME]: () => ({ kind: ColorThemeKind.Light }) });
    const scope = {
      matchMedia: (media: string) => ({
        media,
        native: true
      })
    };
    await installColorScheme({
      scope,
      port: fake.port
    });
    assert.deepEqual(scope.matchMedia("(min-width: 10px)"), {
      media: "(min-width: 10px)",
      native: true
    });
    assert.deepEqual(scope.matchMedia("(prefers-color-scheme: dark) and (min-width: 1px)"), {
      media: "(prefers-color-scheme: dark) and (min-width: 1px)",
      native: true
    });
  });

  it("matches the four kinds as the two schemes and two contrasts", () => {
    function row(kind: number) {
      return [
        ["prefers-color-scheme", "light"],
        ["prefers-color-scheme", "dark"],
        ["prefers-contrast", "more"],
        ["prefers-contrast", "no-preference"],
        ["prefers-contrast", "less"],
        ["prefers-color-scheme", "bogus"]
      ].map(([feature, value]) =>
        themeMatches({
          kind,
          feature: feature ?? "",
          value: value ?? ""
        })
      );
    }

    assert.deepEqual(row(ColorThemeKind.Light), [true, false, false, true, false, false]);
    assert.deepEqual(row(ColorThemeKind.Dark), [false, true, false, true, false, false]);
    assert.deepEqual(row(ColorThemeKind.HighContrast), [false, true, true, false, false, false]);
    assert.deepEqual(row(ColorThemeKind.HighContrastLight), [true, false, true, false, false, false]);
  });
});

describe("focus", () => {
  it("answers hasFocus from the window and fires focus and blur on the window", async () => {
    const fake = createFakePort({ [ParityMember.WINDOW_STATE]: () => ({ focused: true }) });
    const window = new EventTarget();
    const document = { hasFocus: () => false };
    const seen: string[] = [];
    window.addEventListener("focus", () => seen.push("focus"));
    window.addEventListener("blur", () => seen.push("blur"));
    const uninstall = await installWindowState({
      scope: {
        dispatchEvent: event => window.dispatchEvent(event),
        document
      },
      port: fake.port
    });
    assert.equal(document.hasFocus(), true);
    fake.emit(ParityMember.WINDOW_STATE_CHANGED, { focused: false });
    fake.emit(ParityMember.WINDOW_STATE_CHANGED, { focused: false });
    assert.equal(document.hasFocus(), false);
    fake.emit(ParityMember.WINDOW_STATE_CHANGED, { focused: true });
    assert.deepEqual(seen, ["blur", "focus"]);
    uninstall();
    assert.equal(document.hasFocus(), false);
    assert.equal(fake.listenerCount(ParityMember.WINDOW_STATE_CHANGED), 0);
  });
});

describe("relayed fetch", () => {
  const encoder = new TextEncoder();

  it("goes through the host only after the page's own fetch fails as a TypeError", async () => {
    const { port, calls } = createFakePort({
      [ParityMember.FETCH]: () => ({
        status: 201,
        statusText: "Created",
        headers: [["x-a", "b"]],
        body: encoder.encode("hi")
      })
    });
    let count = 0;
    const relay = createRelayFetch({
      async native() {
        count++;
        throw new TypeError("Failed to fetch");
      },
      port
    });
    const response = await relay("https://x.dev/a", {
      method: "POST",
      body: "payload"
    });
    assert.equal(count, 1);
    assert.equal(response.status, 201);
    assert.equal(response.headers.get("x-a"), "b");
    assert.equal(await response.text(), "hi");
    const sent = calls[0]?.args[0];
    assert.ok(isRelayRequest(sent));
    assert.equal(sent.method, "POST");
    assert.equal(new TextDecoder().decode(sent.body), "payload");
  });

  it("leaves what works, an abort and non-network errors alone", async () => {
    const { port, calls } = createFakePort();
    const works = createRelayFetch({
      native: async () => new Response("ok"),
      port
    });
    assert.equal(await (await works("https://x.dev/")).text(), "ok");

    const controller = new AbortController();
    const aborting = createRelayFetch({
      async native() {
        controller.abort();
        throw new TypeError("aborted");
      },
      port
    });
    await assert.rejects(async () => aborting("https://x.dev/", { signal: controller.signal }), TypeError);

    const broken = createRelayFetch({
      async native() {
        throw new RangeError("odd");
      },
      port
    });
    await assert.rejects(async () => broken("https://x.dev/"), RangeError);
    assert.equal(calls.length, 0);
  });

  it("rethrows the page's error when the host cannot answer, and nulls bodiless statuses", async () => {
    const failing = createRelayFetch({
      async native() {
        throw new TypeError("cors");
      },
      port: createFakePort({ [ParityMember.FETCH]: () => "nonsense" }).port
    });
    await assert.rejects(async () => failing("https://x.dev/"), { message: "cors" });

    const empty = createRelayFetch({
      async native() {
        throw new TypeError("cors");
      },
      port: createFakePort({
        [ParityMember.FETCH]: () => ({
          status: 204,
          statusText: "",
          headers: [],
          body: new Uint8Array()
        })
      }).port
    });
    const response = await empty("https://x.dev/");
    assert.equal(response.status, 204);
    assert.equal(response.body, null);
    await sleep(0);
  });
});
