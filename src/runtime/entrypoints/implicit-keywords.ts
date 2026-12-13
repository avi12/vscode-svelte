// The documentation of CSS keywords and HTML attributes every extension gets, with or without a `defineSymbolDocs` of its
// own. An entrypoint that documents symbols in CSS or HTML and has not turned that off already brings it, so the
// implicit registration leaves that part out and no page is made twice
import type { ExtensionContext } from "vscode";
import type * as vscodeTypes from "vscode";

import type { Entrypoint } from "#entrypoint/define.ts";

import { register } from "./registrations.ts";
import { reachesMarkup, reachesStyles } from "./symbol-docs.ts";

const STYLE_SELECTOR = ["css", "scss", "less", "svelte"];
const MARKUP_SELECTOR = ["html", "svelte"];

/** Which of the two are documented for every extension, from the plugin config. */
export interface ImplicitDocs {
  isCss: boolean;
  isHtml: boolean;
}

/** Whether an entrypoint is a `defineSymbolDocs` that already documents the CSS keywords. */
function bringsKeywords(definition: Entrypoint) {
  return definition.kind === "symbolDocs" && definition.cssKeywords !== false && reachesStyles(definition.selector);
}

/** Whether an entrypoint is a `defineSymbolDocs` that already documents the HTML attributes. */
function bringsAttributes(definition: Entrypoint) {
  return definition.kind === "symbolDocs" && definition.htmlAttributes !== false && reachesMarkup(definition.selector);
}

/**
 * Registers the CSS keyword and HTML attribute docs for the extension, each unless one of its entrypoints already does.
 * @returns Whether a registration was made
 */
export function startImplicitKeywords({
  vscode,
  context,
  started,
  wanted
}: {
  vscode: typeof vscodeTypes;
  context: ExtensionContext;
  started: readonly Entrypoint[];
  wanted: ImplicitDocs;
}) {
  const isCss = wanted.isCss && !started.some(bringsKeywords);
  const isHtml = wanted.isHtml && !started.some(bringsAttributes);
  if (!isCss && !isHtml) {
    return false;
  }

  context.subscriptions.push(
    register({
      vscode,
      context,
      definition: {
        kind: "symbolDocs",
        selector: [...(isCss ? STYLE_SELECTOR : []), ...(isHtml ? MARKUP_SELECTOR : [])],
        cssKeywords: isCss,
        htmlAttributes: isHtml
      }
    })
  );
  return true;
}
