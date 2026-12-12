// What a page in an editor inset does for itself, which VS Code does not: it takes over the state and the look of the
// page it replaces, and it stays put while the code scrolls sideways. VS Code makes an inset as wide as the longest line and
// scrolls it with the code, so the page lays itself out in the part of itself that is on screen
import { PREVIEW_ATTRIBUTE } from "#shared/vite/preview.ts";
import { INSET_META, readInsetContent } from "#webview/shell/inset-shell.ts";
import type { InsetShell } from "#webview/shell/inset-shell.ts";

import { visibleBox } from "./inset-box.ts";
import type { Span } from "./inset-box.ts";

/** How wide each strip that reports whether it is on screen is. */
const STRIP_PIXELS = 32;

/** One threshold a pixel of a strip, so the edges are exact. */
const THRESHOLDS = Array.from({ length: STRIP_PIXELS + 1 }, (_, pixel) => pixel / STRIP_PIXELS);

/** How long a page has to draw what the host answers its first message with, before its predecessor's picture goes. */
const DRAW_MILLISECONDS = 300;

/** How long the picture stays at most, for a host that says nothing. */
const SNAPSHOT_MILLISECONDS = 3000;

/** The part of the webview API that holds the page's state. */
interface StateStore {
  getState(): unknown;
  setState<State>(state: State): State;
}

/** What the inset's shell says; undefined in any other page, and where there is no document. */
function readShell() {
  const content = globalThis.document?.querySelector?.(`meta[name="${INSET_META}"]`)?.getAttribute("content");
  return content ? readInsetContent(content) : undefined;
}

/** Applies what an inset's shell says; does nothing in any other page. */
export function joinInset(api: StateStore) {
  const shell = readShell();
  if (!shell) {
    return;
  }

  const hasStateToTake = shell.state !== undefined && api.getState() === undefined;
  if (hasStateToTake) {
    api.setState(shell.state);
  }

  if (shell.isSnapshot) {
    dropSnapshotOnceDrawn();
  }

  stayInView(shell);
}

/**
 * The page as it looks now, as HTML for the shell of the page that replaces it. Undefined outside an inset, and while
 * the page still shows a preview, which says it has not drawn itself yet.
 */
export function takeSnapshot() {
  const app = readShell() ? document.querySelector("#app") : null;
  const hasNothingDrawn = !app || document.querySelector(`[${PREVIEW_ATTRIBUTE}]`) !== null;
  if (hasNothingDrawn) {
    return undefined;
  }

  const rules = [...document.styleSheets].flatMap(sheet => [...sheet.cssRules].map(rule => rule.cssText));
  const box = document.createElement("div");
  box.style.cssText = document.body.style.cssText;
  box.style.height = "100%";
  box.innerHTML = app?.innerHTML ?? "";
  return `<style>${rules.join("\n").replaceAll("</", "<\\/")}</style>${box.outerHTML}`;
}

/** For a page that never calls `removePreview`. */
function dropSnapshotOnceDrawn() {
  function drop() {
    document.querySelector(`[${PREVIEW_ATTRIBUTE}]`)?.remove();
  }

  window.addEventListener("message", () => setTimeout(drop, DRAW_MILLISECONDS), { once: true });
  setTimeout(drop, SNAPSHOT_MILLISECONDS);
}

/**
 * Watches thin strips across the page: the browser reports which of them the editor around the webview lets through,
 * and the document is laid out over those.
 */
function stayInView(shell: InsetShell) {
  const onScreen = new Map<Element, Span>();
  const strips = document.createElement("div");
  strips.setAttribute("aria-hidden", "true");
  strips.style.cssText = "position:fixed;top:0;bottom:0;left:0;width:0;pointer-events:none;visibility:hidden";
  const observer = new IntersectionObserver(
    entries => {
      for (const { target, isIntersecting, intersectionRect } of entries) {
        if (isIntersecting) {
          onScreen.set(target, intersectionRect);
        } else {
          onScreen.delete(target);
        }
      }

      place();
    },
    { threshold: THRESHOLDS }
  );

  function place() {
    const box = visibleBox({
      spans: [...onScreen.values()],
      pageWidth: window.innerWidth,
      shell
    });
    // Off screen nothing is reported, and the last place stands
    if (!box) {
      return;
    }

    const { style } = document.body;
    style.marginLeft = `${box.left}px`;
    style.width = `${box.width}px`;
  }

  /** One strip for each {@link STRIP_PIXELS} of the page's width. */
  function cover() {
    const wanted = Math.ceil(window.innerWidth / STRIP_PIXELS);
    while (strips.childElementCount < wanted) {
      const strip = document.createElement("i");
      const left = strips.childElementCount * STRIP_PIXELS;
      strip.style.cssText = `position:fixed;top:0;bottom:0;left:${left}px;width:${STRIP_PIXELS}px`;
      strips.append(strip);
      observer.observe(strip);
    }

    place();
  }

  // Beside the body, which this moves
  document.documentElement.append(strips);
  window.addEventListener("resize", cover);
  cover();
}
