// The VS Code resources that outlive generations, as the runtime's tests need them.
import type * as vscode from "vscode";

/** Not frozen, like VS Code's terminal objects. */
export function fakeTerminal(creationOptions: Partial<vscode.ExtensionTerminalOptions> = {}) {
  const exitStatus: { code: number } | undefined = undefined;
  return {
    creationOptions,
    name: creationOptions.name,
    exitStatus,
    isDisposed: false,
    show() {},
    dispose() {
      this.isDisposed = true;
    }
  };
}

/** A collection that tells whether it was disposed, which empties it. */
export function fakeDiagnosticCollection(name: string | undefined) {
  return {
    name,
    entries: new Map<string, string[]>(),
    isDisposed: false,
    dispose() {
      this.entries.clear();
      this.isDisposed = true;
    }
  };
}

/** A quick pick or an input box. */
export function fakeQuickInput() {
  const hidden = new Set<() => unknown>();
  return {
    title: "",
    value: "",
    isOpen: false,
    isDisposed: false,
    onDidHide(listener: () => unknown) {
      hidden.add(listener);
      return {
        dispose: () => hidden.delete(listener)
      };
    },
    show() {
      this.isOpen = true;
    },
    hide() {
      if (!this.isOpen) {
        return;
      }

      this.isOpen = false;
      for (const listener of hidden) {
        listener();
      }
    },
    dispose() {
      this.hide();
      this.isDisposed = true;
    }
  };
}

/** Frozen, as VS Code's decoration types are. */
export function fakeDecorationType({
  options,
  disposals
}: {
  options: vscode.DecorationRenderOptions;
  disposals: string[];
}) {
  const key = JSON.stringify(options);
  return Object.freeze({
    key,
    dispose() {
      disposals.push(key);
    }
  });
}

/** Language status items, whose ids VS Code accepts once until they are disposed. */
export function fakeLanguageStatus() {
  const items = new Map<
    string,
    {
      id: string;
      selector: unknown;
      text: string;
      dispose(): void;
    }
  >();
  return {
    items,
    create(id: string, selector: unknown) {
      if (items.has(id)) {
        throw new Error(`LanguageStatusItem with id '${id}' ALREADY exists`);
      }

      const item = {
        id,
        selector,
        text: "",
        dispose() {
          items.delete(id);
        }
      };
      items.set(id, item);
      return item;
    }
  };
}
