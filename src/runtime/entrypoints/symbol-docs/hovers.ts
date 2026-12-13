// What the other hover providers of a document answer at a place, so the hover written here adds only what they lack.
// The built-in services and a language server each answer with a page of their own, and VS Code stacks the pages
import type { Hover, MarkdownString, Position, TextDocument } from "vscode";
import type * as vscodeTypes from "vscode";

const HOVER_COMMAND = "vscode.executeHoverProvider";

interface Place {
  document: TextDocument;
  position: Position;
}

function isMarkdown(value: unknown): value is MarkdownString {
  return typeof value === "object" && value !== null && "value" in value && typeof value.value === "string";
}

function isHover(value: unknown): value is Hover {
  return typeof value === "object" && value !== null && "contents" in value && Array.isArray(value.contents);
}

/** The text of a hover's pages: code blocks of a signature are not text to compare. */
export function hoverTexts({ contents }: Hover) {
  return contents.flatMap(content => {
    if (typeof content === "string") {
      return [content];
    }

    return isMarkdown(content) ? [content.value] : [];
  });
}

/** Asks every hover provider but the caller's own what they say at a place. */
export function createOtherHovers(vscode: typeof vscodeTypes) {
  const asking = new Set<string>();

  function keyOf({ document, position }: Place) {
    return `${document.uri.toString()}@${document.version}:${position.line}:${position.character}`;
  }

  return {
    /** Whether the provider is being asked by its own question: it must answer nothing then. */
    isOwnQuestion(where: Place) {
      return asking.has(keyOf(where));
    },
    /** The pages the other providers show at the place. */
    async pagesAt(where: Place) {
      const key = keyOf(where);
      asking.add(key);
      try {
        const answer: unknown = await vscode.commands.executeCommand(HOVER_COMMAND, where.document.uri, where.position);
        return Array.isArray(answer) ? answer.filter(isHover).flatMap(hoverTexts) : [];
      } catch {
        return [];
      } finally {
        asking.delete(key);
      }
    }
  };
}
