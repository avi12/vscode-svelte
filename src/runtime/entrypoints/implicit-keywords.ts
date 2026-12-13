// The documentation of CSS keywords every extension gets, with or without a `defineSymbolDocs` of its own. An entrypoint
// that documents symbols in CSS and has not turned the keywords off already brings them, so the implicit registration
// then stays out and no page is made twice
import type { ExtensionContext } from "vscode";
import type * as vscodeTypes from "vscode";

import type { Entrypoint } from "#entrypoint/define.ts";

import { register } from "./registrations.ts";
import { reachesStyles } from "./symbol-docs.ts";

const STYLE_SELECTOR = ["css", "scss", "less", "svelte"];

/** Whether an entrypoint is a `defineSymbolDocs` that already documents the CSS keywords. */
function bringsKeywords(definition: Entrypoint) {
  return definition.kind === "symbolDocs" && definition.cssKeywords !== false && reachesStyles(definition.selector);
}

/**
 * Registers the CSS keyword docs for the extension unless one of its entrypoints already does.
 * @returns Whether the implicit registration was made
 */
export function startImplicitKeywords({
  vscode,
  context,
  started
}: {
  vscode: typeof vscodeTypes;
  context: ExtensionContext;
  started: readonly Entrypoint[];
}) {
  if (started.some(bringsKeywords)) {
    return false;
  }

  context.subscriptions.push(
    register({
      vscode,
      context,
      definition: {
        kind: "symbolDocs",
        selector: STYLE_SELECTOR
      }
    })
  );
  return true;
}
