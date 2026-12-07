// @ts-check
// Which way a request goes out, decided as VS Code decides it for the `fetch` of a built extension: its `http`
// settings, then the environment's proxy variables, then the system's proxy. Read for every request, so a changed
// setting applies to the next one
"use strict";

/** How the relay sends a request. The names match `tooling/crates/vscode-relay/src/protocol.rs` */
const ProxyRoute = Object.freeze(
  /** @type {const} */ ({
    DIRECT: "direct",
    SYSTEM: "system",
    THROUGH: "through"
  })
);

/** @typedef {"direct" | "system" | { through: { url: string, authorization: string | null } }} Route */
/** @typedef {{ get(key: string): unknown }} HttpSettings The `http` section of VS Code's configuration */

/** `http.proxySupport` that leaves proxies alone. */
const PROXY_SUPPORT_OFF = "off";
/** Hosts VS Code never sends through a proxy. */
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "[::ffff:7f00:1]"]);
/** A proxy address VS Code takes; any other is ignored. */
const PROXY_URL = /^(?:http|https|socks|socks4|socks4a|socks5|socks5h):\/\//iu;
const DEFAULT_PORTS = Object.freeze({
  "http:": "80",
  "https:": "443"
});
const EVERY_HOST = "*";

/**
 * Whether a `noProxy` list names the host: each entry is a domain, with its subdomains, and maybe a port.
 * @param {{ entries: string[], url: URL }} parts
 */
function isBypassed({ entries, url }) {
  const host = `.${url.hostname.toLowerCase()}`;
  const port = url.port || Object(DEFAULT_PORTS)[url.protocol];
  return entries.some(entry => {
    const [name = "", only] = entry.trim().toLowerCase().split(":");
    if (name === EVERY_HOST) {
      return true;
    }

    const domain = name.startsWith(".") ? name : `.${name}`;
    return name !== "" && host.endsWith(domain) && (!only || only === port);
  });
}

/**
 * The way the relay is to send a request; nothing when it cannot send as VS Code would, which leaves the request to
 * the extension host's own `fetch`.
 * @param {{ url: URL, settings: HttpSettings | undefined, env: Record<string, string | undefined> }} parts
 * @returns {Route | undefined}
 */
function routeFor({ url, settings, env }) {
  /** @param {{ key: string, fallback: unknown }} setting `fallback` is VS Code's default. */
  function read({ key, fallback }) {
    return settings?.get(key) ?? fallback;
  }

  // Electron's network stack, Node's bundled certificates alone, or `fetch` left unpatched
  const isOnlyTheHosts =
    !read({
      key: "fetchAdditionalSupport",
      fallback: true
    }) ||
    Boolean(
      read({
        key: "electronFetch",
        fallback: false
      })
    ) ||
    !read({
      key: "systemCertificates",
      fallback: true
    });
  if (isOnlyTheHosts) {
    return undefined;
  }

  const isDirect =
    read({
      key: "proxySupport",
      fallback: "override"
    }) === PROXY_SUPPORT_OFF || LOOPBACK_HOSTS.has(url.hostname);
  if (isDirect) {
    return ProxyRoute.DIRECT;
  }

  const configured = /** @type {string[]} */ (
    read({
      key: "noProxy",
      fallback: []
    })
  );
  const entries = configured.length > 0 ? configured : (env["no_proxy"] || env["NO_PROXY"] || "").split(",");
  if (
    isBypassed({
      entries,
      url
    })
  ) {
    return ProxyRoute.DIRECT;
  }

  const proxy = [
    read({
      key: "proxy",
      fallback: ""
    }),
    env["https_proxy"] || env["HTTPS_PROXY"] || env["http_proxy"] || env["HTTP_PROXY"]
  ]
    .map(value => String(value ?? "").trim())
    .find(value => PROXY_URL.test(value));
  if (proxy === undefined) {
    return ProxyRoute.SYSTEM;
  }

  const authorization = read({
    key: "proxyAuthorization",
    fallback: null
  });
  return {
    [ProxyRoute.THROUGH]: {
      url: proxy,
      authorization: typeof authorization === "string" && authorization !== "" ? authorization : null
    }
  };
}

module.exports = {
  ProxyRoute,
  routeFor
};
