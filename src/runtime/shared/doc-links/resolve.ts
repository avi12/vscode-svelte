import { mdnAnchoredUrl, mdnPropertyUrl } from "./mdn-links.ts";

const MDN = "https://developer.mozilla.org/docs/Web";
const MDN_ROOTS = new Set(["CSS", "HTML", "API", "JavaScript", "Reference", "Elements", "Global_Objects"]);
const TAG = /^[a-z][a-z0-9]*$/u;

// Verified on the live MDN pages: an `<input>` page anchors these attributes; other attributes of it have pages of
// their own that were not fetched, so they fall to the element page
const HTML_ANCHORS: Readonly<Record<string, readonly string[]>> = { input: ["placeholder", "type"] };
// Verified members: `Element/<member>` pages (inherited ones such as addEventListener live on EventTarget, so are not
// listed) and `Global_Objects/Array/<member>` (no `prototype` segment)
const JS_MEMBERS: Readonly<
  Record<
    string,
    {
      base: string;
      members: readonly string[];
    }
  >
> = {
  Element: {
    base: `${MDN}/API/Element`,
    members: [
      "after",
      "animate",
      "append",
      "attachShadow",
      "before",
      "checkVisibility",
      "closest",
      "getAttribute",
      "getBoundingClientRect",
      "hasAttribute",
      "insertAdjacentHTML",
      "matches",
      "prepend",
      "querySelector",
      "querySelectorAll",
      "remove",
      "removeAttribute",
      "replaceChildren",
      "replaceWith",
      "scrollIntoView",
      "setAttribute",
      "toggleAttribute",
      "className",
      "classList",
      "id",
      "innerHTML"
    ]
  },
  Array: {
    base: `${MDN}/JavaScript/Reference/Global_Objects/Array`,
    members: ["at", "forEach", "from", "isArray", "length", "map", "of"]
  }
};

/** What a symbol is: a CSS property or value, an HTML element or attribute, or a JS/DOM API member, and what encloses it. */
export interface DocSubject {
  domain: "css" | "html" | "js";
  name: string;
  /** The property of a value, the element of an attribute, the interface of a member. */
  parent?: string | undefined;
}

/** A documentation link: where it goes and what it says. */
export interface DocLink {
  url: string;
  label: string;
}

/**
 * The text of the link to an MDN page, derived from its URL.
 *
 * @example
 * mdnLabel("https://developer.mozilla.org/docs/Web/CSS/display#flex"); // "MDN: display flex"
 */
export function mdnLabel(url: string) {
  const [path = "", fragment] = url.slice(`${MDN}/`.length).split("#");
  const rest = path
    .split("/")
    .filter(part => !MDN_ROOTS.has(part))
    .join(".");
  return `MDN: ${rest}${fragment === undefined ? "" : ` ${fragment}`}`;
}

function specific({ domain, name, parent }: DocSubject) {
  if (domain === "css") {
    return parent === undefined
      ? undefined
      : mdnAnchoredUrl({
          property: parent,
          value: name
        });
  }

  if (domain === "html") {
    const isAnchored = parent !== undefined && HTML_ANCHORS[parent]?.includes(name) === true;
    return isAnchored ? `${MDN}/HTML/Reference/Elements/${parent}#${name}` : undefined;
  }

  const entry = parent === undefined ? undefined : JS_MEMBERS[parent];
  return entry?.members.includes(name) === true ? `${entry.base}/${name}` : undefined;
}

function enclosing({ domain, name, parent }: DocSubject) {
  if (domain === "css") {
    return mdnPropertyUrl(parent ?? name);
  }

  if (domain === "html") {
    const element = parent ?? name;
    return TAG.test(element) ? `${MDN}/HTML/Reference/Elements/${element}` : undefined;
  }

  return JS_MEMBERS[parent ?? name]?.base;
}

const cache = new Map<string, DocLink | undefined>();

/**
 * The one link a symbol's documentation ends with: (1) the verified MDN page or anchor of that exact value or member;
 * (2) else `vendor`, the page a plugin supplies for a symbol of its own platform (a Microsoft Learn page, say), already
 * labelled; (3) else the MDN page of the enclosing property, element or API, for standard web symbols only; (4) else
 * none. Pure and cached.
 *
 * @example
 * resolveDocLink({ subject: { domain: "css", name: "flex", parent: "display" } }); // MDN display#flex
 * resolveDocLink({ subject: { domain: "css", name: "move", parent: "cursor" }, vendor: { url, label: "InputSystemCursorShape" } });
 * @param options - The symbol and, optionally, the plugin's own page for it.
 * @returns The link, or undefined.
 */
export function resolveDocLink({ subject, vendor }: { subject: DocSubject; vendor?: DocLink | undefined }) {
  const key = JSON.stringify([subject, vendor]);
  if (cache.has(key)) {
    return cache.get(key);
  }

  const exact = specific(subject);
  const outer = enclosing(subject);
  const resolved =
    exact !== undefined
      ? {
          url: exact,
          label: mdnLabel(exact)
        }
      : (vendor ??
        (outer === undefined
          ? undefined
          : {
              url: outer,
              label: mdnLabel(outer)
            }));
  cache.set(key, resolved);
  return resolved;
}

/**
 * Every link a symbol's documentation ends with, in one row: the web page first (the verified MDN anchor, else the
 * enclosing MDN page for a standard symbol), then each `vendors` page a plugin supplies for what the symbol is called on
 * its own platform. A symbol with no MDN page (a plugin-only one) gets only the vendor pages.
 *
 * @example
 * resolveDocLinks({ subject: { domain: "css", name: "move", parent: "cursor" }, vendors: [shapePage] });
 * // [MDN cursor, shapePage]
 * @param options - The symbol and the plugin's own pages for it.
 * @returns The links, web first; empty when there are none.
 */
export function resolveDocLinks({ subject, vendors = [] }: { subject: DocSubject; vendors?: readonly DocLink[] }) {
  const exact = specific(subject);
  const web = exact ?? enclosing(subject);
  const links =
    web === undefined
      ? []
      : [
          {
            url: web,
            label: mdnLabel(web)
          }
        ];
  const seen = new Set(links.map(({ url }) => url));
  return [...links, ...vendors.filter(({ url }) => !seen.has(url) && seen.add(url))];
}
