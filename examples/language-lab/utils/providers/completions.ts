import { CompletionItem, CompletionItemKind, languages, MarkdownString, Range } from "vscode";
import type { Position, TextDocument } from "vscode";

import { flagsOf } from "@/utils/document-flags.ts";
import { FLAG_VALUE, KNOWN_FLAGS } from "@/utils/flags.ts";
import { LANGUAGE } from "@/utils/ids.ts";

function valueItems() {
  return Object.values(FLAG_VALUE).map(value => new CompletionItem(value, CompletionItemKind.Value));
}

/** The flags the document does not set yet, each inserted with its `=`. */
function nameItems(document: TextDocument) {
  const used = new Set(flagsOf(document).map(flag => flag.name));
  return [...KNOWN_FLAGS]
    .filter(([name]) => !used.has(name))
    .map(([name, description]) => {
      const item = new CompletionItem(name, CompletionItemKind.Property);
      item.insertText = `${name} = `;
      item.documentation = new MarkdownString(description);
      // Offer the values right after the name is accepted
      item.command = {
        command: "editor.action.triggerSuggest",
        title: "Suggest a value"
      };
      return item;
    });
}

/** Completes flag names before the `=` and their values after it. */
export function registerCompletions() {
  return languages.registerCompletionItemProvider(
    LANGUAGE,
    {
      provideCompletionItems(document: TextDocument, position: Position) {
        const typed = document.getText(new Range(position.line, 0, position.line, position.character));
        return typed.includes("=") ? valueItems() : nameItems(document);
      }
    },
    "="
  );
}
