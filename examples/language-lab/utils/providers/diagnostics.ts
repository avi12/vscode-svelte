import { Diagnostic, DiagnosticSeverity, Disposable, languages, workspace } from "vscode";
import type { Range, TextDocument } from "vscode";

import { flagsOf } from "@/utils/document-flags.ts";
import { isFlagValue, KNOWN_FLAGS } from "@/utils/flags.ts";
import { LANGUAGE } from "@/utils/ids.ts";

/** Each diagnostic's `code`, which tells the quick fixes what to offer. */
export const PROBLEM = {
  UNKNOWN_FLAG: "unknown-flag",
  INVALID_VALUE: "invalid-value",
  DUPLICATE: "duplicate-flag"
} as const;

interface Problem {
  range: Range;
  message: string;
  code: (typeof PROBLEM)[keyof typeof PROBLEM];
  severity?: DiagnosticSeverity;
}

function diagnosticOf({ range, message, code, severity = DiagnosticSeverity.Warning }: Problem) {
  const diagnostic = new Diagnostic(range, message, severity);
  diagnostic.code = code;
  return diagnostic;
}

function problemsOf(document: TextDocument) {
  const seen = new Set<string>();
  return flagsOf(document).flatMap(({ name, value, nameRange, valueRange }) => {
    const problems: Problem[] = [];
    if (!KNOWN_FLAGS.has(name)) {
      problems.push({
        range: nameRange,
        message: `Unknown flag "${name}".`,
        code: PROBLEM.UNKNOWN_FLAG
      });
    }

    if (!isFlagValue(value)) {
      problems.push({
        range: valueRange,
        message: "A flag is either on or off.",
        code: PROBLEM.INVALID_VALUE,
        severity: DiagnosticSeverity.Error
      });
    }

    if (seen.has(name)) {
      problems.push({
        range: nameRange,
        message: `"${name}" is set twice.`,
        code: PROBLEM.DUPLICATE
      });
    }

    seen.add(name);
    return problems.map(diagnosticOf);
  });
}

/**
 * Reports the problems of every open flags document. It checks the open ones right away: a host swap disposes the
 * previous collection with its problems, and the new code reports them again at once.
 */
export function createDiagnostics() {
  const collection = languages.createDiagnosticCollection(LANGUAGE);

  function check(document: TextDocument) {
    if (document.languageId !== LANGUAGE) {
      return;
    }

    collection.set(document.uri, problemsOf(document));
  }

  for (const document of workspace.textDocuments) {
    check(document);
  }

  return Disposable.from(
    collection,
    workspace.onDidOpenTextDocument(check),
    workspace.onDidChangeTextDocument(({ document }) => check(document)),
    workspace.onDidCloseTextDocument(({ uri }) => collection.delete(uri))
  );
}
