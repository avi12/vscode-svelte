// Shows the value of a custom property before each `var()` that reads it, as an inlay hint. The hints follow the
// edits by themselves, and are asked for again when a setting changes
import type { TextDocument } from "vscode";

import { cssVarValueInlays } from "#runtime/shared/css-custom-properties/var-value-hints.generated.ts";

import { registerVarCompletion, registerVarDiagnostics } from "./css-properties-features.ts";
import { registerVarGutter, registerVarHover } from "./css-properties-picture.ts";
import type { Register } from "./registrations.ts";

const DEFAULT_SELECTOR = [{ language: "svelte" }, { language: "css" }, { language: "scss" }, { language: "less" }];

/** Registers an entrypoint that shows the value of each `var()` of the custom properties it lists. */
export function cssProperties({
  vscode,
  definition: { selector = DEFAULT_SELECTOR, properties, hasValueHints = true },
  context
}: Parameters<Register<"cssProperties">>[0]) {
  function listed() {
    return typeof properties === "function" ? properties(context) : properties;
  }

  const completion = registerVarCompletion({
    vscode,
    selector,
    properties: listed
  });
  const diagnostics = registerVarDiagnostics({
    vscode,
    selector,
    properties: listed
  });
  const hover = registerVarHover({
    vscode,
    selector,
    properties: listed
  });
  const gutter = registerVarGutter({
    vscode,
    selector,
    properties: listed
  });
  const changed = new vscode.EventEmitter<void>();
  const configuration = vscode.workspace.onDidChangeConfiguration(() => changed.fire());
  const provider = vscode.languages.registerInlayHintsProvider(selector, {
    onDidChangeInlayHints: changed.event,
    provideInlayHints(document: TextDocument, range) {
      if (!(typeof hasValueHints === "function" ? hasValueHints(context) : hasValueHints)) {
        return [];
      }

      return cssVarValueInlays({
        text: document.getText(),
        path: document.fileName,
        properties: listed()
      }).flatMap(({ offset, text, tooltip }) => {
        const position = document.positionAt(offset);
        if (!range.contains(position)) {
          return [];
        }

        const hint = new vscode.InlayHint(position, text);
        hint.paddingRight = true;

        if (tooltip !== undefined) {
          hint.tooltip = tooltip;
        }

        return [hint];
      });
    }
  });
  return vscode.Disposable.from(provider, configuration, changed, completion, diagnostics, hover, gutter);
}
