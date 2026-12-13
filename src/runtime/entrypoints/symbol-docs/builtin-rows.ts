// The rows VS Code's own providers already list at a place in a stylesheet. The built-in CSS service takes its own data
// over a `css.customData` entry of the same name, and no extension can reach its rows, so the one way not to repeat a
// row is not to offer it: the documentation of such a name stays in the hover
import type { CancellationToken, CompletionItem, CompletionList, Position, TextDocument } from "vscode";
import type * as vscodeTypes from "vscode";

/** The languages whose rows VS Code's built-in CSS service lists. */
const STYLESHEET_LANGUAGES: ReadonlySet<string> = new Set(["css", "scss", "less"]);
const COMPLETION_COMMAND = "vscode.executeCompletionItemProvider";

function labelOf(item: CompletionItem) {
  return typeof item.label === "string" ? item.label : item.label.label;
}

function isCompletionList(value: unknown): value is CompletionList {
  return typeof value === "object" && value !== null && "items" in value && Array.isArray(value.items);
}

interface Place {
  document: TextDocument;
  position: Position;
}

/** Whether the built-in service of the document's language lists rows there. */
export function hasBuiltinRows(document: TextDocument) {
  return STYLESHEET_LANGUAGES.has(document.languageId);
}

/**
 * Asks every provider but the caller's own which rows they list at a place. The provider that asks is registered too,
 * so it answers nothing while its own question is open; the last answer is kept per place and version of the document.
 */
export function createBuiltinRows(vscode: typeof vscodeTypes) {
  const asking = new Set<string>();
  let last:
    | {
        key: string;
        labels: Promise<Set<string>>;
      }
    | undefined;

  function keyOf({ document, position }: Place) {
    return `${document.uri.toString()}@${document.version}:${position.line}:${position.character}`;
  }

  async function ask({ document, position, key }: Place & { key: string }) {
    asking.add(key);
    try {
      const answer: unknown = await vscode.commands.executeCommand(COMPLETION_COMMAND, document.uri, position);
      return new Set(isCompletionList(answer) ? answer.items.map(labelOf) : []);
    } catch {
      return new Set<string>();
    } finally {
      asking.delete(key);
    }
  }

  return {
    /** Whether the provider is being asked by its own question: it must answer nothing then. */
    isOwnQuestion(where: Place) {
      return asking.has(keyOf(where));
    },
    /** The labels the other providers list; none when the question was cancelled. */
    async labelsAt({ document, position, token }: Place & { token: CancellationToken }) {
      const key = keyOf({
        document,
        position
      });
      if (last?.key !== key) {
        last = {
          key,
          labels: ask({
            document,
            position,
            key
          })
        };
      }

      const labels = await last.labels;
      return token.isCancellationRequested ? undefined : labels;
    }
  };
}
