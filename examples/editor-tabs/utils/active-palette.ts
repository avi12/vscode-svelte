import { Disposable, EventEmitter, workspace } from "vscode";
import type { Event, TextDocument } from "vscode";

/** The palette last focused in a palette editor, which the preview follows. */
export interface ActivePalette {
  readonly document: TextDocument | undefined;
  /** Fires when another palette is selected and when the selected one's text changes. */
  readonly onDidChange: Event<void>;
  select(document: TextDocument): void;
  /** Forgets `document` if it is the selected one, as when its editor closes. */
  release(document: TextDocument): void;
  dispose(): void;
}

export function createActivePalette() {
  let selected: TextDocument | undefined;
  const changed = new EventEmitter<void>();
  const subscriptions = Disposable.from(
    changed,
    workspace.onDidChangeTextDocument(({ document }) => {
      if (document !== selected) {
        return;
      }

      changed.fire();
    })
  );

  function set(document: TextDocument | undefined) {
    selected = document;
    changed.fire();
  }

  return {
    get document() {
      return selected;
    },
    onDidChange: changed.event,
    select: set,
    release(document) {
      if (document !== selected) {
        return;
      }

      set(undefined);
    },
    dispose: () => subscriptions.dispose()
  } satisfies ActivePalette;
}
