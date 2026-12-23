// The CSS and HTML names VS Code's own services know, in the oldest and in the newest version this package supports:
// the two versions of @vscode/web-custom-data they are built with (0.6.0 is VS Code 1.105.0's, 0.6.4 is 1.151.1's)
import newestCss from "vscode-data-newest/data/browsers.css-data.json" with { type: "json" };
import newestHtml from "vscode-data-newest/data/browsers.html-data.json" with { type: "json" };
import oldestCss from "vscode-data-oldest/data/browsers.css-data.json" with { type: "json" };
import oldestHtml from "vscode-data-oldest/data/browsers.html-data.json" with { type: "json" };
import * as z from "zod";

import engines from "#shared/engines/engines.generated.json" with { type: "json" };

import type { CssList } from "./standards.ts";

/** The Chromium of the newest VS Code. */
export const NEWEST_CHROMIUM = Math.max(...engines.map(({ chromium }) => chromium));

const references = z
  .array(
    z.object({
      name: z.string(),
      url: z.string()
    })
  )
  .default([]);
const cssEntries = z.array(
  z.looseObject({
    name: z.string(),
    description: z.string().default(""),
    references,
    values: z.array(z.looseObject({ name: z.string() })).optional()
  })
);
const cssData = z.object({
  properties: cssEntries,
  atDirectives: cssEntries,
  pseudoClasses: cssEntries,
  pseudoElements: cssEntries
} satisfies Record<CssList, typeof cssEntries>);

const htmlAttributes = z.array(
  z.looseObject({
    name: z.string(),
    description: z.unknown().optional()
  })
);
const htmlData = z.object({
  tags: z.array(
    z.object({
      name: z.string(),
      description: z.unknown().optional(),
      references,
      attributes: htmlAttributes
    })
  ),
  globalAttributes: htmlAttributes
});

const CALL = "()";

/** A name as it is compared: VS Code writes some functional pseudo names without their parentheses. */
function plain(name: string) {
  return name.replace(CALL, "");
}

const css = {
  newest: cssData.parse(newestCss),
  all: [oldestCss, newestCss].map(data => cssData.parse(data))
};
const html = {
  newest: htmlData.parse(newestHtml),
  all: [oldestHtml, newestHtml].map(data => htmlData.parse(data))
};

/** What the newest VS Code says of a CSS name. */
export function newestCssEntry({ list, name }: { list: CssList; name: string }) {
  return css.newest[list].find(entry => plain(entry.name) === plain(name));
}

/** What the newest VS Code says of an element. */
export function newestTag(name: string | undefined) {
  return html.newest.tags.find(tag => tag.name === name);
}

/** Whether both versions of VS Code know a CSS name. */
export function isKnownCss({ list, name }: { list: CssList; name: string }) {
  return css.all.every(data => data[list].some(entry => plain(entry.name) === plain(name)));
}

/** Whether both versions of VS Code know an element, an attribute of one, or an attribute every element takes. */
export function isKnownHtml({ tag, attribute }: { tag: string | undefined; attribute: string | undefined }) {
  return html.all.every(({ tags, globalAttributes }) => {
    const element = tags.find(({ name }) => name === tag);
    return attribute === undefined
      ? element !== undefined
      : [...globalAttributes, ...(element?.attributes ?? [])].some(({ name }) => name === attribute);
  });
}
