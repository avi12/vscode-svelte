import * as z from "zod/mini";

// `window.open` and clicks on links to the web, over `env.openExternal`: a webview ignores both
import { createGuard } from "#lib/zod-guard.ts";
import { combine, defineOn } from "#web/parity/install.ts";
import { ParityMember } from "#web/parity/port.ts";
import type { ParityPort } from "#web/parity/port.ts";

const OPENABLE_PROTOCOLS = new Set(["http:", "https:"]);
const SELF_TARGETS = new Set(["", "_self"]);

/** The URL to open outside the page, or `undefined` for what the page handles itself. */
function externalUrl({ url, base }: { url: string | URL; base: string }) {
  const parsed = URL.canParse(url, base) ? new URL(url, base) : undefined;
  return parsed !== undefined && OPENABLE_PROTOCOLS.has(parsed.protocol) ? parsed.href : undefined;
}

const isAnchor = createGuard(
  z.object({
    localName: z.literal("a"),
    href: z.string(),
    target: z.string()
  })
);
const PRIMARY_BUTTON = 0;

/** What the click handler reads of a click. */
interface ClickEvent {
  button: number;
  defaultPrevented: boolean;
  composedPath(): unknown[];
  preventDefault(): void;
}

/** The scope `installOpen` works on. */
export interface OpenScope {
  open(url?: string | URL, target?: string, features?: string): unknown;
  location: { href: string };
  document: {
    addEventListener(type: "click", listener: (event: ClickEvent) => void): void;
    removeEventListener(type: "click", listener: (event: ClickEvent) => void): void;
  };
}

/**
 * Opens http and https URLs in the user's browser and answers `null`, as `window.open` with `noopener` does. Differences
 * from the web: no `Window` comes back, and `target` and `features` are ignored. Other URLs go to the page's own
 * `window.open`. Clicks on links to the web, outside the page, open the same way instead of being blocked.
 */
export function installOpen({ scope, port }: { scope: OpenScope; port: ParityPort }) {
  const native = scope.open.bind(scope);

  function openExternal(url: string) {
    void port.call(ParityMember.OPEN_EXTERNAL, [url]);
  }

  function onClick(event: ClickEvent) {
    const anchor = event.composedPath().find(isAnchor);
    if (event.defaultPrevented || anchor === undefined || event.button !== PRIMARY_BUTTON) {
      return;
    }

    const url = externalUrl({
      url: anchor.href,
      base: scope.location.href
    });
    const isInPage =
      url !== undefined &&
      SELF_TARGETS.has(anchor.target) &&
      new URL(url).origin === new URL(scope.location.href).origin;
    if (url === undefined || isInPage) {
      return;
    }

    event.preventDefault();
    openExternal(url);
  }

  scope.document.addEventListener("click", onClick);
  return combine([
    () => scope.document.removeEventListener("click", onClick),
    defineOn({
      target: scope,
      key: "open",
      value(url?: string | URL, target?: string, features?: string) {
        const external =
          url === undefined
            ? undefined
            : externalUrl({
                url,
                base: scope.location.href
              });
        if (external === undefined) {
          return native(url, target, features);
        }

        openExternal(external);
        return null;
      }
    })
  ]);
}
