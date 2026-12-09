// @ts-check
// Puts the page client ahead of everything in a page, and lets the page's own policy take what the client adds later
"use strict";
const { pageClient } = require("./client.cjs");
const { trackLifetime } = require("./lifetime.cjs");
const { createMorph } = require("./morph.cjs");
const { createProxy } = require("./proxy.cjs");

/** What tells a page that holds the client. */
const CLIENT_MARK = "<script data-vscode-svelte>";
const DOCTYPE = /^\s*(?:<!doctype[^>]*>)?/iu;
const POLICY = /(<meta\s+http-equiv=["']Content-Security-Policy["']\s+content=(["']))([\s\S]*?)(\2)/giu;
/** Directives that must take what the host serves, as `blob:`. */
const SERVED = ["img-src", "media-src", "font-src", "style-src"];

/**
 * A policy that also takes the client's scripts and what the host serves for it. `'unsafe-inline'` already takes them,
 * and a nonce beside it would end that.
 * @param {{ policy: string, nonce: string }} parts
 */
function loosened({ policy, nonce }) {
  const directives = new Map(
    policy
      .split(";")
      .map(text => text.trim().split(/\s+/u))
      .filter(([name]) => name)
      .map(([name = "", ...values]) => [name.toLowerCase(), values])
  );
  /** @param {{ name: string, source: string }} added */
  function add({ name, source }) {
    const values = directives.get(name) ?? directives.get("default-src");
    // With neither, everything is taken already
    if (values) {
      directives.set(name, [...values.filter(value => value !== "'none'"), source]);
    }
  }
  const scripts = directives.get("script-src") ?? directives.get("default-src") ?? [];
  const isInline = scripts.includes("'unsafe-inline'") && !scripts.some(value => /^'(?:nonce|sha)/u.test(value));
  if (!isInline) {
    add({
      name: "script-src",
      source: `'nonce-${nonce}'`
    });
  }

  for (const name of SERVED) {
    add({
      name,
      source: "blob:"
    });
  }
  return [...directives].map(([name, values]) => [name, ...values].join(" ")).join("; ");
}

/**
 * The page as a development webview is given it. A page the code lets run no scripts runs the client's alone.
 * @param {{ html: string, settings: import("./client.cjs").Settings }} parts
 */
function withClient({ html, settings }) {
  const helpers = [trackLifetime, createMorph, createProxy].map(helper => `${helper.name}: ${helper}`);
  const data = JSON.stringify(settings).replaceAll("<", "\\u003c");
  const call = `(${pageClient})({ settings: ${data}, ${helpers.join(", ")} });`;
  const [doctype = ""] = DOCTYPE.exec(html) ?? [];
  // Ahead of the page's own policy, which therefore does not hold the client back
  const only = settings.scripts
    ? ""
    : `<meta http-equiv="Content-Security-Policy" content="script-src 'nonce-${settings.nonce}'">`;
  const rest = html.slice(doctype.length).replace(POLICY, (_, open, quote, policy) => {
    const content = loosened({
      policy,
      nonce: settings.nonce
    });
    return `${open}${content}${quote}`;
  });
  return `${doctype}${CLIENT_MARK}${call}</script>${only}${rest}`;
}

module.exports = {
  withClient,
  CLIENT_MARK
};
