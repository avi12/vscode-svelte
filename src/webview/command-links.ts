// The page's side of `command:` links under dev: those that name the extension are sent to the host at the click,
// which knows what holds its contributions then
import { HOST_SWAP_MESSAGE } from "#shared/protocol.ts";

const SCHEME = "command:";
/** What a development page shell names to route every command link, so edited `enableCommandUris` apply at once. */
const EVERY = "*";

/** The link a click lands on, if it is a `command:` one; a link inside a shadow root too. */
function linkOf(event: Event) {
  const links = event.composedPath().map(target => {
    const isElement = typeof target === "object" && "getAttribute" in target;
    return isElement && typeof target.getAttribute === "function" ? String(target.getAttribute("href")) : "";
  });
  return links.find(link => link.startsWith(SCHEME));
}

/**
 * Sends to the host the links its shell names; a shell that names none, as a built page's, leaves every link to VS Code.
 */
export function routeCommandLinks(post: (message: unknown) => void) {
  const named = globalThis.document?.querySelector(`meta[name="${HOST_SWAP_MESSAGE}"]`)?.getAttribute("content");
  if (!named) {
    return;
  }

  const [key = "", ...commands] = named.split(" ");
  // Capturing, to be ahead of VS Code's own listener
  document.addEventListener(
    "click",
    event => {
      const link = linkOf(event);
      const [command = ""] = link?.slice(SCHEME.length).split("?") ?? [];
      const isNamed = link?.includes("?") && commands.includes(command);
      const isRouted = link !== undefined && (commands.includes(EVERY) || isNamed);
      if (!isRouted) {
        return;
      }

      event.preventDefault();
      event.stopImmediatePropagation();
      post({ [key]: link });
    },
    true
  );
}
