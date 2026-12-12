import type { Attachment } from "svelte/attachments";

import "#components/base.css";

const ID_PREFIX = "vscode-svelte-tooltip-";

/** A tooltip of an element whose own text may be cut short: the hover then starts with that text in full. */
export interface TruncatableTooltip {
  text: string;
  /** The element's text, shown before `text` only while an ellipsis cuts it. */
  fullText: string;
}

/** One attachment per content, so a re-render with the same text leaves an open tooltip alone. */
const attachments = new Map<string, Attachment<HTMLElement>>();
let tooltips = 0;

/**
 * For an element that cannot take `interestfor` (only buttons and links can, where the browser has it): the same
 * popover, shown on hover and keyboard focus. The stylesheet delays it.
 */
function showOnHover({ element, hover }: { element: HTMLElement; hover: HTMLElement }) {
  const listeners = new AbortController();
  const { signal } = listeners;

  function show() {
    // The element anchors it, with no `anchor-name`, which the element may use for a list of its own
    hover.showPopover({ source: element });
  }

  function hide() {
    hover.hidePopover();
  }

  function leave({ relatedTarget }: PointerEvent) {
    const isStaying = relatedTarget instanceof Node && [element, hover].some(part => part.contains(relatedTarget));
    if (!isStaying) {
      hide();
    }
  }

  hover.dataset["delayed"] = "";
  element.addEventListener("pointerenter", show, { signal });
  element.addEventListener("pointerleave", leave, { signal });
  hover.addEventListener("pointerleave", leave, { signal });
  element.addEventListener("pointerdown", hide, { signal });
  element.addEventListener("keydown", hide, { signal });
  element.addEventListener("blur", hide, { signal });
  element.addEventListener(
    "focus",
    () => {
      if (element.matches(":focus-visible")) {
        show();
      }
    },
    { signal }
  );

  return () => listeners.abort();
}

/** Whether an ellipsis cuts text of the element or of anything in it, at its size now. */
function isTruncated(element: HTMLElement) {
  return [element, ...element.querySelectorAll("*")].some(
    part => part.scrollWidth > part.clientWidth && getComputedStyle(part).textOverflow === "ellipsis"
  );
}

function createAttachment({ text, fullText }: { text: string; fullText: string | undefined }) {
  return function attach(element: HTMLElement) {
    const hover = document.createElement("div");
    tooltips += 1;
    hover.id = `${ID_PREFIX}${tooltips}`;
    hover.className = "vscode-svelte-tooltip";
    hover.popover = "hint";
    hover.textContent = text;
    document.body.append(hover);

    if (fullText) {
      // Measured as it opens: the element's width changes with the view's
      hover.addEventListener("beforetoggle", () => {
        hover.textContent = isTruncated(element) ? `${fullText} · ${text}` : text;
      });
    }

    // A description that repeats the name would be read twice
    const described = element.getAttribute("aria-describedby");
    if (element.getAttribute("aria-label") !== text) {
      hover.role = "tooltip";
      element.setAttribute("aria-describedby", described ? `${described} ${hover.id}` : hover.id);
    }

    let stopListening: (() => void) | undefined;
    if ("interestForElement" in element) {
      element.setAttribute("interestfor", hover.id);
    } else {
      stopListening = showOnHover({
        element,
        hover
      });
    }

    return () => {
      stopListening?.();
      element.removeAttribute("interestfor");
      hover.remove();

      if (described) {
        element.setAttribute("aria-describedby", described);
        return;
      }

      element.removeAttribute("aria-describedby");
    };
  };
}

/**
 * A hover that looks as VS Code's, in place of the browser's `title`: `{@attach tooltip(text)}`. A button or link shows
 * it through `interestfor`, so the browser opens it on hover, keyboard focus and long press, and closes it with Escape.
 * It can be pointed at, and describes its element to assistive technology.
 */
export function tooltip(content: string | TruncatableTooltip) {
  const { text, fullText }: Partial<TruncatableTooltip> & Pick<TruncatableTooltip, "text"> =
    typeof content === "string"
      ? {
          text: content
        }
      : content;
  const key = JSON.stringify([text, fullText]);
  const attach =
    attachments.get(key) ??
    createAttachment({
      text,
      fullText
    });
  attachments.set(key, attach);
  return attach;
}
