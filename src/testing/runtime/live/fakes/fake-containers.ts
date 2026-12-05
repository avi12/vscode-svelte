// VS Code's panels, tree views and controllers, as the runtime's swap tests need them.
import assert from "node:assert/strict";

import type * as vscode from "vscode";

import { createEventEmitter, createFakeVscode, createPanel } from "#testing/runtime/fake-vscode.ts";

/** Anything disposable, which tells whether it was disposed. */
function fakeResource<Extra extends object>(extra: Extra) {
  return {
    ...extra,
    isDisposed: false,
    dispose() {
      this.isDisposed = true;
    }
  };
}

/** A controller whose children are listed as they are made. */
function fakeController(factory: string) {
  const children: ReturnType<typeof fakeChild>[] = [];
  /** A run profile, comment thread or resource group. */
  function fakeChild() {
    return fakeResource({
      comments: new Array<string>()
    });
  }
  function child(..._args: string[]) {
    const made = fakeChild();
    children.push(made);
    return made;
  }
  return fakeResource({
    factory,
    children,
    items: new Set<string>(),
    inputBox: {
      value: ""
    },
    executeHandler: "",
    createRunProfile: child,
    createCommentThread: child,
    createResourceGroup: child
  });
}

/** VS Code with panels, tree views and controllers that the test can look at. */
export function fakeContainers() {
  const fake = createFakeVscode();
  const panels: ReturnType<typeof createPanel>[] = [];
  const trees: {
    provider: vscode.TreeDataProvider<string>;
    view: {
      isDisposed: boolean;
    };
  }[] = [];
  const controllers: ReturnType<typeof fakeController>[] = [];
  const messages: {
    isDisposed: boolean;
  }[] = [];
  const serializers = new Map<string, vscode.WebviewPanelSerializer>();

  /** A factory of controllers that, like VS Code's, takes each id once until it is disposed. */
  function factory(name: string) {
    return (...[id]: string[]) => {
      const isTaken = controllers.some(made => made.factory === `${name}:${id}` && !made.isDisposed);
      assert.ok(!isTaken, `${name} ${id} already exists`);
      const controller = fakeController(`${name}:${id}`);
      controllers.push(controller);
      return controller;
    };
  }

  const module = {
    ...fake.module,
    window: {
      ...fake.module.window,
      createWebviewPanel(..._args: [string, string, number]) {
        const panel = createPanel();
        panels.push(panel);
        return panel.asPanel();
      },
      registerWebviewPanelSerializer(...[viewType, serializer]: [string, vscode.WebviewPanelSerializer]) {
        serializers.set(viewType, serializer);
        return fakeResource({});
      },
      createTreeView(...[, options]: [string, vscode.TreeViewOptions<string>]) {
        const view = fakeResource({
          message: "",
          onDidChangeSelection: createEventEmitter<unknown>().event
        });
        trees.push({
          provider: options.treeDataProvider,
          view
        });
        return view;
      },
      setStatusBarMessage(..._args: unknown[]) {
        const message = fakeResource({});
        messages.push(message);
        return message;
      }
    },
    tests: {
      createTestController: factory("test")
    },
    comments: {
      createCommentController: factory("comment")
    },
    scm: {
      createSourceControl: factory("scm")
    },
    notebooks: {
      createNotebookController: factory("notebook")
    }
  };
  return {
    module,
    panels,
    trees,
    controllers,
    messages
  };
}
