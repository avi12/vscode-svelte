// The names CSS and HTML have, and which browser ships each: the standards' CSS index (@webref/css) and MDN's browser
// data. Both are exact dev dependencies, so nothing here asks the network
import browserData from "@mdn/browser-compat-data" with { type: "json" };
import type { CompatStatement, Identifier } from "@mdn/browser-compat-data";
import webref from "@webref/css/css.json" with { type: "json" };
import * as z from "zod";

/** The lists of `css.customData`, one for each kind of name. */
export const CssList = {
  PROPERTIES: "properties",
  AT_DIRECTIVES: "atDirectives",
  PSEUDO_CLASSES: "pseudoClasses",
  PSEUDO_ELEMENTS: "pseudoElements"
} as const;
export type CssList = (typeof CssList)[keyof typeof CssList];

/** The browsers whose releases count as shipping a name. */
const ENGINES = ["chrome", "firefox", "safari"] as const;
const RELEASED_VERSION = /^≤?(?<version>\d+(?:\.\d+)?)/u;
/** What a name has around it that its key in the browser data has not. */
const MARKS = /^(?:::?|@)|\(\)$/gu;
/** A name of one browser's own. */
const VENDOR = /^[:@]*-/u;
const MDN_LABEL = "MDN Reference";
const STANDARD_LABEL = "Specification";
const MDN_GLOBAL_ATTRIBUTES = "https://developer.mozilla.org/docs/Web/HTML/Reference/Global_attributes";

/** The page a name is explained on. */
export interface Reference {
  name: string;
  url: string;
}

/** The first version of `browser` that has the name without a flag, a prefix or another spelling. */
export function releaseOf({ compat, browser }: { compat: CompatStatement; browser: (typeof ENGINES)[number] }) {
  const statement = [compat.support[browser] ?? []]
    .flat()
    .find(
      each =>
        each.flags === undefined &&
        each.prefix === undefined &&
        each.alternative_name === undefined &&
        each.version_removed === undefined &&
        RELEASED_VERSION.test(String(each.version_added))
    );
  const version = RELEASED_VERSION.exec(String(statement?.version_added))?.groups?.["version"];
  return version === undefined ? undefined : Number(version);
}

/** Whether a browser ships the name and no one is told to stop using it. */
export function isInUse(compat: CompatStatement | undefined) {
  return (
    compat !== undefined &&
    compat.status?.deprecated !== true &&
    ENGINES.some(
      browser =>
        releaseOf({
          compat,
          browser
        }) !== undefined
    )
  );
}

/** The MDN page of a name, else the place in the standard that defines it, else `fallback`. */
function referenceOf({ compat, fallback }: { compat: CompatStatement | undefined; fallback: Reference }) {
  const [standard] = [compat?.spec_url ?? []].flat();
  if (compat?.mdn_url !== undefined) {
    return {
      name: MDN_LABEL,
      url: compat.mdn_url
    };
  }

  return standard === undefined
    ? fallback
    : {
        name: STANDARD_LABEL,
        url: standard
      };
}

const definition = z.object({
  name: z.string(),
  href: z.string().default(""),
  syntax: z.string().optional()
});
/** The CSS index, as far as it is read. */
const index = z
  .object({
    properties: z.array(definition),
    atrules: z.array(
      z.object({
        ...definition.shape,
        descriptors: z.array(definition).default([])
      })
    ),
    selectors: z.array(definition)
  })
  .parse(webref);

/** The definitions of one kind; a pseudo-element's old spelling with one colon is not a name of its own. */
function definitionsOf(list: CssList) {
  const { properties, atrules, selectors } = index;
  const elements = selectors.filter(({ name }) => name.startsWith("::"));
  const oldSpellings = new Set(elements.map(({ name }) => name.slice(1)));
  return {
    [CssList.PROPERTIES]: [...atrules.flatMap(({ descriptors }) => descriptors), ...properties],
    [CssList.AT_DIRECTIVES]: atrules,
    [CssList.PSEUDO_CLASSES]: selectors.filter(({ name }) => !name.startsWith("::") && !oldSpellings.has(name)),
    [CssList.PSEUDO_ELEMENTS]: elements
  }[list];
}

/** What `identifier` holds, without the data about itself. */
function membersOf(identifier: Identifier | undefined) {
  return Object.entries(identifier ?? {}).filter((member): member is [string, Identifier] => member[0] !== "__compat");
}

/** What browsers do with each name of one kind, by the name without its colons, parentheses or `@`. */
function browserDataOf(list: CssList) {
  const { properties, "at-rules": atRules, selectors } = browserData.css;
  const owner = {
    [CssList.PROPERTIES]: properties,
    [CssList.AT_DIRECTIVES]: atRules,
    [CssList.PSEUDO_CLASSES]: selectors,
    [CssList.PSEUDO_ELEMENTS]: selectors
  }[list];
  return new Map(membersOf(owner).map(([key, { __compat: compat }]) => [key, compat]));
}

/** Every name of one kind the standards define, a vendor's own names left out. */
export function cssNames(list: CssList) {
  const inBrowsers = browserDataOf(list);
  const standard = definitionsOf(list).filter(({ name }) => !VENDOR.test(name));
  // By name: a property wins over a descriptor of the same name
  return [...new Map(standard.map(each => [each.name, each])).values()].map(({ name, href, syntax }) => {
    const compat = inBrowsers.get(name.replaceAll(MARKS, ""));
    return {
      name,
      compat,
      ...(list === CssList.PROPERTIES ? { syntax } : {}),
      reference: referenceOf({
        compat,
        fallback: {
          name: STANDARD_LABEL,
          url: href
        }
      })
    };
  });
}

/** The attributes among what an element is listed with: a behaviour has a description, an attribute only its name. */
function attributesOf({ owner, tag, fallback }: { owner: Identifier; tag?: string; fallback: Reference }) {
  return membersOf(owner).flatMap(([name, { __compat: compat }]) =>
    compat === undefined || compat.description !== undefined
      ? []
      : [
          {
            tag,
            attribute: name.toLowerCase(),
            compat,
            reference: referenceOf({
              compat,
              fallback
            })
          }
        ]
  );
}

/**
 * Every element and attribute of HTML that a browser has or had: an element has no `attribute`, and an attribute that
 * every element takes no `tag`.
 */
export function htmlNames() {
  const { elements, global_attributes: globals = {} } = browserData.html;
  const fallback = {
    name: MDN_LABEL,
    url: MDN_GLOBAL_ATTRIBUTES
  };
  const inElements = membersOf(elements).flatMap(([tag, owner]) => {
    const compat = owner.__compat;
    if (compat === undefined) {
      return [];
    }

    const reference = referenceOf({
      compat,
      fallback
    });
    return [
      {
        tag,
        attribute: undefined,
        compat,
        reference
      },
      ...attributesOf({
        owner,
        tag,
        fallback: reference
      })
    ];
  });
  return [
    ...inElements,
    ...attributesOf({
      owner: globals,
      fallback
    })
  ];
}

/** One name {@link htmlNames} gives. */
export type HtmlName = ReturnType<typeof htmlNames>[number];
