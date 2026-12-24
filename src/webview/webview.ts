import type { Event, Uri, Webview, WebviewOptions } from "vscode";
import * as z from "zod/mini";

import { createGuard } from "#lib/zod-guard.ts";
import { DECLARED_SOURCES_META, PAGE_ENTRY, PAGES_OUT_FOLDER, PUBLIC_BASE_META } from "#shared/protocol.ts";
import { PREVIEW_ATTRIBUTE } from "#shared/vite/preview.ts";
import { publicHref } from "#shared/vite/public-url.ts";

import { COLOR_SCHEME_STYLE } from "./shell/color-scheme.ts";
import { developmentSources, policyText } from "./shell/csp.ts";
import type { PageCsp } from "./shell/csp.ts";
import { insetMeta } from "./shell/inset-shell.ts";
import type { InsetShell } from "./shell/inset-shell.ts";
import { mergedOptions } from "./shell/options.ts";
import type { PageOptions } from "./shell/options.ts";
import type { WindowAllowance } from "./window/host/allowance.ts";
import { createWindowBridge } from "./window/host/bridge.ts";

export { createWindowBridge, PAGES_OUT_FOLDER };
export type { PageCsp, PageOptions, WindowAllowance };

/** The random bytes in each production shell's script nonce. */
const NONCE_BYTES = 16;

const isOrigin = createGuard(z.string());

/**
 * `DEV_ORIGIN_GLOBAL` of `protocol.ts` as an identifier, which the development loader's Vite replaces with this extension's
 * pages server.
 */
declare const vscodeSvelteDevOrigin: unknown;

/** The pages' development server, when the extension runs under the development loader. */
export function devPagesOrigin() {
  const origin = typeof vscodeSvelteDevOrigin === "undefined" ? undefined : vscodeSvelteDevOrigin;
  return isOrigin(origin) ? origin : undefined;
}

/** A page shown in a webview, with the messages it sends the host. */
export interface ShownPage<Message> {
  /** The webview of the view or panel that shows the page. */
  webview: Webview;
  /** The extension's folder, `context.extensionUri`. */
  extensionUri: Uri;
  /** The page's folder in the entrypoints folder. */
  page: string;
  /**
   * HTML shown from the first paint, before the page's script ran, until the page calls `removePreview` of
   * `vscode-svelte/page`. Escape what it holds; styles go in `style` attributes.
   */
  preview?: string;
  /** Sources added to the page's strict policy, in development and in the build alike. */
  csp?: PageCsp;
  /**
   * Webview options beside the page's own: further `localResourceRoots`, `enableCommandUris`, `enableForms`,
   * `portMapping`. Options already set on the webview stay.
   */
  options?: PageOptions;
  /** Guards what the page sends: a message crossing the webview boundary is untyped data. */
  isMessage?(value: unknown): value is Message;
  onMessage?(message: Message): void;
  /** What the page may call through `vscode-svelte/window`; nothing when omitted. */
  allow?: WindowAllowance;
  /**
   * The `onDidDispose` of the view or panel, which ends what its page still shows through
   * `vscode-svelte/window`, such as a progress.
   */
  onDidDispose?: Event<void>;
  /** What an editor inset's page is told; `showPageInset` fills it in. */
  inset?: InsetShell;
}

/** A page of the extension, served by the development server. */
export interface DevPage {
  /** The development server's origin, from {@link devPagesOrigin}. */
  origin: string;
  /** The page's folder; the page runs `<page>/main.ts`. */
  page: string;
  /** The webview's `cspSource`. */
  cspSource: string;
  /** As {@link ShownPage.preview}. */
  preview?: string | undefined;
  /** As {@link ShownPage.csp}. */
  csp?: PageCsp | undefined;
  /** As {@link ShownPage.inset}. */
  inset?: InsetShell | undefined;
}

/** A page of the extension, in the webview that shows it. */
export interface Page {
  /** The webview that shows the page. */
  webview: Pick<Webview, "asWebviewUri" | "cspSource">;
  /** The extension's folder, `context.extensionUri`. */
  extensionUri: Uri;
  /** The page's folder in the entrypoints folder. */
  page: string;
  /** As {@link ShownPage.preview}. */
  preview?: string | undefined;
  /** As {@link ShownPage.csp}. */
  csp?: PageCsp | undefined;
  /** As {@link ShownPage.inset}. */
  inset?: InsetShell | undefined;
}

/** A public file of the extension, for the webview that loads it. */
export interface WebviewPublicFile {
  /** The webview that loads the file. */
  webview: Pick<Webview, "asWebviewUri">;
  /** The extension's folder, `context.extensionUri`. */
  extensionUri: Uri;
  /** The file's path in the `public` folder, with or without a leading `/`. */
  file: string;
}

/** What a page shell holds besides the document skeleton. */
interface Shell {
  /** The Content Security Policy. */
  policy: string;
  head: readonly string[];
  preview?: string | undefined;
  /** After the `#app` element. */
  body: readonly string[];
}

/**
 * The webview shell of `page`: served by the development server while the extension runs under the development
 * loader ({@link devPageHtml}), otherwise from the pages `vscode-svelte build` wrote, under a strict policy with a
 * fresh script nonce. Either way the body's `color-scheme` follows VS Code's theme, so `light-dark()` does.
 */
export function pageHtml({ webview, extensionUri, page, preview, csp, inset }: Page) {
  const origin = devPagesOrigin();
  if (origin !== undefined) {
    return devPageHtml({
      origin,
      page,
      cspSource: webview.cspSource,
      preview,
      csp,
      inset
    });
  }

  /** A built page's file, as the webview loads it. */
  function webviewUri(file: string) {
    return webview
      .asWebviewUri(
        pagesUri({
          extensionUri,
          file
        })
      )
      .toString();
  }

  const { cspSource } = webview;
  const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(NONCE_BYTES))));
  const script = webviewUri(`${page}.js`);
  const styles = `${page}.css`;
  const isStyled = hasPagesFile({
    extensionUri,
    file: styles
  });
  const stylesheet = isStyled ? [`<link rel="stylesheet" href="${webviewUri(styles)}">`] : [];
  const head = [publicBaseMeta(`${webviewUri("")}/`), ...insetHead(inset), ...stylesheet];
  return shellHtml({
    policy: policyText({
      directives: {
        "default-src": ["'none'"],
        // The entry's own imports carry no nonce; they load from the extension's resources
        // A graphics library may compile WebAssembly, which runs no script text
        "script-src": [`'nonce-${nonce}'`, cspSource, "'wasm-unsafe-eval'"],
        // Svelte writes static `style` attributes through its templates and adds a `<style>` per running transition
        "style-src": [cspSource, "'unsafe-inline'"],
        "img-src": [cspSource, "data:", "blob:"],
        "font-src": [cspSource, "data:"],
        // Audio a page makes itself plays from a `blob:` URL, as under the development server
        "media-src": [cspSource, "data:", "blob:"],
        // A worker starts from a blob: URL that imports its module, the page's resources being another origin
        "worker-src": [cspSource, "blob:"],
        // A page may `fetch` its public files, and a worker what is in it
        "connect-src": [cspSource, "data:"]
      },
      csp
    }),
    head,
    preview,
    body: [`<script type="module" nonce="${nonce}" src="${script}"></script>`]
  });
}

/**
 * The URL by which `webview` loads a file of the extension's `public` folder: from the development server while the
 * extension runs under the development loader, otherwise from beside the built pages.
 */
export function publicUrl({ webview, extensionUri, file }: WebviewPublicFile) {
  const origin = devPagesOrigin();
  if (origin !== undefined) {
    return publicHref({
      base: `${origin}/`,
      file
    });
  }

  const uri = pagesUri({
    extensionUri,
    file
  });
  return webview.asWebviewUri(uri).toString();
}

/** The shell's element that tells the page where its public files are. */
function publicBaseMeta(base: string) {
  return `<meta name="${PUBLIC_BASE_META}" content="${base}">`;
}

function insetHead(inset: InsetShell | undefined) {
  return inset ? [insetMeta(inset)] : [];
}

/** The webview options a page needs: scripts, and the built pages as its only local resources. */
export function pageOptions(extensionUri: Uri) {
  return {
    enableScripts: true,
    localResourceRoots: [pagesUri({ extensionUri })]
  } satisfies WebviewOptions;
}

/**
 * The webview shell that loads `page` from the development server, with hot module replacement. It carries no
 * per-call nonce: a host swap re-resolves the view with the same HTML, which VS Code skips, so the page keeps its
 * state; scripts are trusted by the development server's origin instead. It allows any network source, since an open
 * document's policy cannot be loosened later; the page warns of one that `csp` does not declare.
 */
export function devPageHtml({ origin, page, cspSource, preview, csp, inset }: DevPage) {
  const sources = developmentSources(csp);
  const any = sources.directives;
  return shellHtml({
    policy: policyText({
      directives: {
        "default-src": ["'none'"],
        // VS Code injects its theme variables and default styles inline, and the dev server each component's styles
        "style-src": [cspSource, origin, "'unsafe-inline'"],
        "script-src": [cspSource, origin, "blob:", "'wasm-unsafe-eval'"],
        "img-src": [cspSource, origin, "data:", "blob:", ...any["img-src"]],
        "font-src": [cspSource, origin, "data:", ...any["font-src"]],
        "media-src": [cspSource, origin, "data:", "blob:", ...any["media-src"]],
        "frame-src": any["frame-src"],
        "worker-src": [origin, "blob:"],
        // The page's own resources too, as in the build: `fetch(asWebviewUri(...))`
        "connect-src": [origin, cspSource, "data:", ...any["connect-src"]]
      },
      csp: sources.csp
    }),
    head: [
      publicBaseMeta(`${origin}/`),
      `<meta name="${DECLARED_SOURCES_META}" content="${sources.declared}">`,
      ...insetHead(inset)
    ],
    preview,
    body: [`<script type="module" src="${origin}/${page}/${PAGE_ENTRY}"></script>`]
  });
}

/** A place among the built pages. */
interface PagesPlace {
  /** The extension's folder, `context.extensionUri`. */
  extensionUri: Uri;
  /** A file in the built pages' folder; omit for the folder itself. */
  file?: string;
}

/** The built pages' folder in the extension, or a file in it. */
function pagesUri({ extensionUri, file = "" }: PagesPlace) {
  const below = [PAGES_OUT_FOLDER, file].filter(Boolean).join("/");
  return extensionUri.with({ path: `${extensionUri.path}/${below}`.replaceAll(/\/{2,}/gu, "/") });
}

/**
 * Whether the build wrote this file. A web extension host cannot tell synchronously, so there the answer is yes: a
 * link to a stylesheet that is not there changes nothing on the page.
 */
function hasPagesFile({ extensionUri, file }: Required<PagesPlace>) {
  // No Node builtin may be imported by what a web bundle holds
  const nodeFiles = globalThis.process?.getBuiltinModule?.("node:fs");
  return nodeFiles?.existsSync(`${extensionUri.fsPath}/${PAGES_OUT_FOLDER}/${file}`) ?? true;
}

/** The preview lies over the page, so the page lays itself out underneath as it will show. */
function previewLayer(preview: string | undefined) {
  const style = "position:fixed;inset:0;z-index:2147483647;overflow:hidden;background:var(--vscode-editor-background)";
  return preview === undefined ? "" : `<div ${PREVIEW_ATTRIBUTE} style="${style}">${preview}</div>\n`;
}

function shellHtml({ policy, head, preview, body }: Shell) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="viewport" content="width=device-width, initial-scale=1">
${COLOR_SCHEME_STYLE}
${lines(head)}</head>
<body>
<div id="app"></div>
${previewLayer(preview)}${lines(body)}</body>
</html>
`;
}

function lines(elements: readonly string[]) {
  return elements.map(element => `${element}\n`).join("");
}

/**
 * Shows `page` in `webview`, passes the page's valid messages to `onMessage` and answers its
 * `vscode-svelte/window` calls within `allow`; returns the subscription, which ends both. Call it from
 * `resolveWebviewView` or after creating a panel.
 */
export function showPage<Message>({
  webview,
  extensionUri,
  page,
  preview,
  isMessage,
  onMessage,
  csp,
  options,
  allow = {},
  onDidDispose,
  inset
}: ShownPage<Message>) {
  webview.options = mergedOptions({
    current: webview.options,
    pagesRoot: pagesUri({ extensionUri }),
    options
  });
  webview.html = pageHtml({
    webview,
    extensionUri,
    page,
    preview,
    csp,
    inset
  });
  const bridge = createWindowBridge({
    webview,
    allow
  });
  const subscription = webview.onDidReceiveMessage((message: unknown) => {
    if (bridge.receive(message) || !isMessage?.(message)) {
      return;
    }

    onMessage?.(message);
  });
  const disposal = onDidDispose?.(() => bridge.dispose());
  const stopListening = subscription.dispose.bind(subscription);
  // The same object, not a wrapper: the development loader disposes the one VS Code returned when it swaps the host
  return Object.assign(subscription, {
    dispose() {
      bridge.dispose();
      disposal?.dispose();
      return stopListening();
    }
  });
}
