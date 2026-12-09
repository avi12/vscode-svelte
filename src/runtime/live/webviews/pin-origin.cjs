// @ts-check
// An open document's policy cannot change, so a page morphed into it keeps the origin the document was written for
"use strict";

/** The name of the page shell's `meta` that holds where its public files are; `PUBLIC_BASE_META` of `protocol.ts`. */
const PUBLIC_BASE_META = "vscode-svelte-public";
const BASE = new RegExp(`<meta name="${PUBLIC_BASE_META}" content="([^"]*)">`, "u");

/**
 * The origin a page shell loads from: its public base without the trailing slash.
 * @param {string} html
 */
function originOf(html) {
  return BASE.exec(html)?.[1]?.replace(/\/$/u, "");
}

const SPECIAL = /[.*+?^${}()|[\]\\]/gu;
/** What may follow an origin of the same address: not more of its port or host. */
const END = String.raw`(?![\w.-])`;

/**
 * `html` as the document `open` can show it: the origin of `open`, in the policy, the script and everything else
 * `html` names. Both are the same page shell, so the one origin is read once and replaced everywhere.
 * @param {{ open: string, html: string }} parts
 */
function pinOrigin({ open, html }) {
  const [kept, asked] = [originOf(open), originOf(html)];
  if (kept === undefined || asked === undefined || kept === asked) {
    return html;
  }

  return html.replaceAll(new RegExp(asked.replaceAll(SPECIAL, String.raw`\$&`) + END, "gu"), kept);
}

module.exports = {
  PUBLIC_BASE_META,
  originOf,
  pinOrigin
};
