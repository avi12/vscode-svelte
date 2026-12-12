// Keeps what the gutter entrypoints draw current: asks again as a document changes or comes into view, and draws an
// answer only if no newer one was asked for and the entrypoint is not disposed, so a slow answer never paints over a
// newer one or outlives a hot swap
import type * as vscodeTypes from "vscode";
import type { Disposable, DocumentSelector, TextDocument } from "vscode";

/** Asks for what one document shows and draws it in its editors. */
export interface DocumentTracker<Answer> {
  /** The last answer drawn for a document, by its URI. */
  answerOf(document: TextDocument): Answer | undefined;
  /** Asks again for one document, or for every visible one. */
  refresh(document?: TextDocument): void;
  dispose(): void;
}

/**
 * Tracks the visible documents a selector matches.
 *
 * @example
 * const tracker = trackDocuments({ vscode, selector, ask: doc => run(doc), draw: ({ document, answer }) => paint(answer) });
 * tracker.refresh();
 */
export function trackDocuments<Answer>({
  vscode,
  selector,
  ask,
  draw,
  label
}: {
  vscode: typeof vscodeTypes;
  selector: DocumentSelector | undefined;
  ask: (document: TextDocument) => Answer | Promise<Answer>;
  draw: (drawn: { document: TextDocument; answer: Answer | undefined }) => void;
  /** Names the entrypoint in the message of an answer that failed. */
  label: string;
}) {
  const answers = new Map<string, Answer>();
  const asked = new Map<string, number>();
  let isDisposed = false;
  let generation = 0;

  function matches(document: TextDocument) {
    return selector === undefined || vscode.languages.match(selector, document) > 0;
  }

  async function update(document: TextDocument) {
    const key = document.uri.toString();
    generation += 1;
    const mine = generation;
    asked.set(key, mine);
    const answer = matches(document) ? await ask(document) : undefined;
    const isStale = isDisposed || asked.get(key) !== mine;
    if (isStale) {
      return;
    }

    if (answer === undefined) {
      answers.delete(key);
    } else {
      answers.set(key, answer);
    }

    draw({
      document,
      answer
    });
  }

  function refresh(document?: TextDocument) {
    const documents = document ? [document] : vscode.window.visibleTextEditors.map(editor => editor.document);
    for (const each of new Set(documents)) {
      update(each).catch((error: unknown) => console.error(`The ${label} could not be drawn`, error));
    }
  }

  const listeners: Disposable[] = [
    vscode.window.onDidChangeVisibleTextEditors(() => refresh()),
    vscode.workspace.onDidChangeTextDocument(change => refresh(change.document))
  ];
  refresh();
  return {
    answerOf: document => answers.get(document.uri.toString()),
    refresh,
    dispose() {
      isDisposed = true;
      for (const listener of listeners) {
        listener.dispose();
      }
    }
  } satisfies DocumentTracker<Answer>;
}
