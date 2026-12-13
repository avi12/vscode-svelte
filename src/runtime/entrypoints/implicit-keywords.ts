// The documentation packs every extension gets, with or without a `defineSymbolDocs` of its own. An entrypoint that
// documents symbols where a pack applies and has not turned it off already brings it, so the implicit registration leaves
// that pack out and no page is made twice
import type { ExtensionContext } from "vscode";
import type * as vscodeTypes from "vscode";

import type { Entrypoint } from "#entrypoint/define.ts";

import { register } from "./registrations.ts";
import { DOCS_PACKS, packsOf } from "./symbol-docs/packs.ts";
import type { PackOptions } from "./symbol-docs/packs.ts";

/**
 * Registers the packs the plugin config wants for the extension, each unless one of its entrypoints already brings it.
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
  /** The pack options the plugin config leaves on. */
  wanted: PackOptions;
}) {
  const brought = new Set(
    started.flatMap(definition =>
      definition.kind === "symbolDocs"
        ? packsOf({
            selector: definition.selector,
            options: definition
          })
        : []
    )
  );
  const needed = DOCS_PACKS.filter(pack => wanted[pack.option] !== false && !brought.has(pack));
  if (needed.length === 0) {
    return false;
  }

  context.subscriptions.push(
    register({
      vscode,
      context,
      definition: {
        kind: "symbolDocs",
        selector: needed.flatMap(pack => pack.languages),
        ...Object.fromEntries(DOCS_PACKS.map(pack => [pack.option, needed.includes(pack)]))
      }
    })
  );
  return true;
}
