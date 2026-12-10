// The development shell allows any network source, so an edited `csp` works without a new document. The build allows
// only the declared ones, so the page says which of what it loaded the build would block
import { DECLARED_SOURCES_META, PUBLIC_BASE_META } from "#shared/protocol.ts";

/** The directive each kind of resource entry loads under; a stylesheet's own loads cannot be told apart. */
const DIRECTIVES: Record<string, string> = {
  fetch: "connect-src",
  xmlhttprequest: "connect-src",
  img: "img-src",
  video: "media-src",
  audio: "media-src",
  iframe: "frame-src"
};
/** Any source, or any port, as a policy writes it. */
const WILDCARD = "*";
/** Where a webview's own resources load from. */
const WEBVIEW_HOST = ".vscode-cdn.net";

/** A load, and the declared sources as the shell writes them. */
interface Load {
  url: URL;
  directive: string;
  declared: string;
}

/** Whether `source`, as a policy writes it, covers `url`. */
function covers({ source, url }: { source: string; url: URL }) {
  const isAnyOrScheme = source === WILDCARD || source === url.protocol;
  if (isAnyOrScheme) {
    return true;
  }

  const [, scheme, host = "", port] = /^(?:([a-z][\w+.-]*):\/\/)?([^/:]+)(?::(\d+|\*))?/iu.exec(source) ?? [];
  const isScheme = scheme === undefined || `${scheme}:` === url.protocol;
  const isHost = host.startsWith("*.") ? url.hostname.endsWith(host.slice(1)) : url.hostname === host;
  const isPort = port === WILDCARD || (port ?? "") === url.port;
  return isScheme && isHost && isPort;
}

/** Whether the build's policy would block this load. */
export function isUndeclared({ url, directive, declared }: Load) {
  const entry = declared.split("; ").find(part => part.startsWith(`${directive} `));
  const sources = entry?.split(" ").slice(1) ?? [];
  return !sources.some(source =>
    covers({
      source,
      url
    })
  );
}

/** Warns of each load the build would block, going by the declared list, which a swap may send anew. */
export function watchDeclaredSources() {
  const meta = globalThis.document?.querySelector(`meta[name="${DECLARED_SOURCES_META}"]`);
  if (!meta) {
    return;
  }

  let declared = meta.getAttribute("content") ?? "";
  const own = globalThis.document.querySelector(`meta[name="${PUBLIC_BASE_META}"]`)?.getAttribute("content") ?? "";
  globalThis.addEventListener?.("message", event => {
    const next: unknown = Object(event.data)[DECLARED_SOURCES_META];
    if (typeof next === "string") {
      declared = next;
    }
  });

  if (typeof PerformanceObserver === "undefined") {
    return;
  }

  new PerformanceObserver(list => {
    for (const entry of list.getEntries()) {
      const directive = "initiatorType" in entry ? DIRECTIVES[String(entry.initiatorType)] : undefined;
      const url = URL.parse(entry.name);
      const isRemote = url !== null && /^https?:$/u.test(url.protocol) && !url.hostname.endsWith(WEBVIEW_HOST);
      const isSkipped = !directive || !isRemote || url.href.startsWith(own);
      if (isSkipped) {
        continue;
      }

      const isBlocked = isUndeclared({
        url,
        directive,
        declared
      });
      if (isBlocked) {
        console.warn(`The build blocks ${url.href}: add its origin to \`csp\` (${directive})`);
      }
    }
  }).observe({
    type: "resource",
    buffered: true
  });
}
