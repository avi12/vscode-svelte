/// <reference types="vite/client" />
// Runs in each development page, and keeps it from ever reloading: what Vite cannot swap into a running page waits for
// the user's reload. Only a page that never started, which shows nothing to lose, is loaded again, through the host
import { PAGE_RELOAD_MESSAGE } from "#shared/protocol.ts";
import type { WebviewApi } from "#webview/page.ts";

/** How long the host gets to answer before it is asked again: it takes no messages while it is swapping. */
const RETRY_MILLISECONDS = 500;
/** How often it is asked: a host that never answers has a shell of its own without a window bridge. */
const ATTEMPTS = 20;
/** A page Vite's client never shows, so a full reload naming it leaves this page alone. */
const OTHER_PAGE = "/vscode-svelte-reloads-through-the-host.html";

declare global {
  // Defined by VS Code in every webview page
  var acquireVsCodeApi: () => WebviewApi;
}

let isRequested = false;

/** Asks the host to load the page again, until it does. */
function requestReload() {
  if (isRequested) {
    return;
  }

  isRequested = true;
  let attempts = 0;
  function ask() {
    globalThis.acquireVsCodeApi().postMessage({ [PAGE_RELOAD_MESSAGE]: true });
    attempts += 1;

    if (attempts < ATTEMPTS) {
      setTimeout(ask, RETRY_MILLISECONDS);
    }
  }
  ask();
}

/** Whether the page shows something. */
function isStarted() {
  return (document.getElementById("app")?.childElementCount ?? 0) > 0;
}

const OPEN_POPOVERS = "[popover]:popover-open";

/** What names a popover across a hot update, which builds its component again, under a new id. */
function popoverName(popover: Element) {
  return popover.getAttribute("aria-label") ?? popover.id;
}

/** A hot update builds the component it changes again, closed: what was open is opened again. */
function keepPopoversOpen() {
  let open = new Set<string>();
  import.meta.hot?.on("vite:beforeUpdate", () => {
    open = new Set([...document.querySelectorAll(OPEN_POPOVERS)].map(popoverName));
  });
  import.meta.hot?.on("vite:afterUpdate", () => {
    // The new component is in the page by the next frame
    requestAnimationFrame(() => {
      for (const popover of document.querySelectorAll<HTMLElement>("[popover]")) {
        const isClosedByUpdate = open.has(popoverName(popover)) && !popover.matches(":popover-open");
        if (isClosedByUpdate) {
          popover.showPopover();
        }
      }
    });
  });
}

/** Takes over every reload of the page; run before the page's own modules, which then share VS Code's API with it. */
export function reloadThroughHost() {
  // VS Code hands out its API once per page, and this runs first, so the page's own code shares it
  const acquire = globalThis.acquireVsCodeApi;
  let api: WebviewApi | undefined;
  globalThis.acquireVsCodeApi = () => (api ??= acquire());

  import.meta.hot?.on("vite:beforeFullReload", payload => {
    payload.path = OTHER_PAGE;

    if (isStarted()) {
      console.warn("Pending until you reload the page: a change that cannot be swapped in");
    } else {
      requestReload();
    }
  });

  keepPopoversOpen();

  // An update after an error: Vite's client reloads the page when its error overlay is still there
  import.meta.hot?.on("vite:beforeUpdate", () => {
    const overlays = document.querySelectorAll("vite-error-overlay");
    if (overlays.length === 0) {
      return;
    }

    for (const overlay of overlays) {
      overlay.remove();
    }

    // A page that failed to start has nothing to update
    if (!isStarted()) {
      requestReload();
    }
  });

  // The server stopped: the client reloads once this returns, so it never does
  import.meta.hot?.on("vite:ws:disconnect", async () => {
    console.warn("The development server stopped; changes are pending until you reload the page");
    await new Promise<never>(() => {});
  });
}
