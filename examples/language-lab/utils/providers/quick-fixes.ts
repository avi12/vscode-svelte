import { CodeAction, CodeActionKind, languages, WorkspaceEdit } from "vscode";
import type { CodeActionContext, Diagnostic, Range, TextDocument } from "vscode";

import { closestFlag, FLAG_VALUE } from "@/utils/flags.ts";
import { LANGUAGE } from "@/utils/ids.ts";

import { PROBLEM } from "./diagnostics.ts";

/** A diagnostic in the document that has it. */
interface Reported {
  document: TextDocument;
  diagnostic: Diagnostic;
}

interface Fix {
  title: string;
  diagnostic: Diagnostic;
  change(edit: WorkspaceEdit): void;
}

interface Replacement extends Reported {
  title: string;
  text: string;
}

function quickFix({ title, diagnostic, change }: Fix) {
  const action = new CodeAction(title, CodeActionKind.QuickFix);
  action.diagnostics = [diagnostic];
  action.edit = new WorkspaceEdit();
  change(action.edit);
  return action;
}

/** A fix that writes `text` over what the diagnostic underlines. */
function replacement({ document, diagnostic, title, text }: Replacement) {
  return quickFix({
    title,
    diagnostic,
    change: edit => edit.replace(document.uri, diagnostic.range, text)
  });
}

function fixesFor({ document, diagnostic }: Reported) {
  const { range, code } = diagnostic;
  switch (code) {
    case PROBLEM.UNKNOWN_FLAG: {
      const name = closestFlag(document.getText(range));
      if (name === undefined) {
        return [];
      }

      return [
        replacement({
          document,
          diagnostic,
          title: `Change to "${name}"`,
          text: name
        })
      ];
    }
    case PROBLEM.INVALID_VALUE:
      return Object.values(FLAG_VALUE).map(value =>
        replacement({
          document,
          diagnostic,
          title: `Set to "${value}"`,
          text: value
        })
      );
    case PROBLEM.DUPLICATE:
      return [
        quickFix({
          title: "Remove this line",
          diagnostic,
          change: edit => edit.delete(document.uri, document.lineAt(range.start.line).rangeIncludingLineBreak)
        })
      ];
    default:
      return [];
  }
}

/** Offers a fix for each of the language's problems in the selection. */
export function registerQuickFixes() {
  return languages.registerCodeActionsProvider(
    LANGUAGE,
    {
      provideCodeActions(document: TextDocument, _range: Range, { diagnostics }: CodeActionContext) {
        return diagnostics.flatMap(diagnostic =>
          fixesFor({
            document,
            diagnostic
          })
        );
      }
    },
    { providedCodeActionKinds: [CodeActionKind.QuickFix] }
  );
}
