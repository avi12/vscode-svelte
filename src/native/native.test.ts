// `vscode-svelte/native` against a fake of the VS Code API that records what the surfaces were given
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

import { fakeEditor, useFakeVscode } from "#testing/window/fake-vscode-module.ts";

useFakeVscode();
const native = await import("./native.ts");

type Listener = (value?: unknown) => void;

/** The part of a quick pick or an input box that the surfaces use: events, state and show and hide. */
class FakeWidget {
  [key: string]: unknown;
  items: {
    source?: unknown;
    buttons?: unknown[];
  }[] = [];
  selectedItems: { source?: unknown }[] = [];
  value = "";
  readonly #listeners = new Map<string, Listener[]>();
  isShown = false;
  isDisposed = false;

  constructor() {
    for (const name of ["onDidAccept", "onDidHide", "onDidChangeValue", "onDidTriggerItemButton"]) {
      this[name] = (listener: Listener) => {
        this.#listeners.set(name, [...(this.#listeners.get(name) ?? []), listener]);
        return { dispose: () => undefined };
      };
    }
  }

  emit({ name, value }: { name: string; value?: unknown }) {
    for (const listener of this.#listeners.get(name) ?? []) {
      listener(value);
    }
  }

  show() {
    this.isShown = true;
  }

  hide() {
    this.emit({ name: "onDidHide" });
  }

  dispose() {
    this.isDisposed = true;
  }
}

function widgetFor(method: string) {
  const widget = new FakeWidget();
  fakeEditor.answers.set(method, () => widget);
  return widget;
}

beforeEach(() => {
  fakeEditor.calls.length = 0;
  fakeEditor.answers.clear();
});

describe("pickValues", () => {
  it("shows icons and buttons, and answers the values of the items accepted", async () => {
    const widget = widgetFor("createQuickPick");
    const answered = native.pickValues({
      title: "Branches",
      canPickMany: true,
      items: [
        { separator: "Local" },
        {
          value: 1,
          label: "main",
          iconId: "git-branch",
          buttons: [
            {
              iconId: "trash",
              tooltip: "Delete"
            }
          ]
        },
        {
          value: 2,
          label: "dev",
          picked: true
        }
      ]
    });
    assert.equal(widget["title"], "Branches");
    assert.equal(widget["canSelectMany"], true);
    assert.equal(widget.isShown, true);
    const [separator, main, dev] = widget.items;
    assert.equal(separator?.source, undefined);
    assert.deepEqual(main?.buttons?.length, 1);
    assert.deepEqual(widget.selectedItems, [dev]);

    widget.selectedItems = [main ?? {}, dev ?? {}];
    widget.emit({ name: "onDidAccept" });
    assert.deepEqual(await answered, [1, 2]);
    assert.equal(widget.isDisposed, true);
  });

  it("calls onButton with the item and the button pressed, and lets it replace the items", async () => {
    const widget = widgetFor("createQuickPick");
    const pressed: string[] = [];
    const answered = native.pickValue({
      items: [
        {
          value: "a",
          label: "a",
          buttons: [{ iconId: "trash" }]
        },
        {
          value: "b",
          label: "b"
        }
      ],
      onButton({ item, button }, controls) {
        pressed.push(`${item.value}:${button.iconId}`);
        controls.setItems([
          {
            value: "b",
            label: "b"
          }
        ]);
      }
    });
    const [first] = widget.items;
    widget.emit({
      name: "onDidTriggerItemButton",
      value: {
        item: first,
        button: first?.buttons?.[0]
      }
    });
    assert.deepEqual(pressed, ["a:trash"]);
    assert.equal(widget.items.length, 1);

    widget.hide();
    assert.equal(await answered, undefined);
  });
});

describe("askText", () => {
  it("refuses an answer with an error and accepts one without", async () => {
    const widget = widgetFor("createInputBox");
    const answered = native.askText({
      title: "Name",
      step: {
        number: 1,
        of: 2
      },
      validate: text => (text === "" ? "A name is needed" : undefined)
    });
    assert.equal(widget["totalSteps"], 2);

    widget.value = "";
    widget.emit({ name: "onDidAccept" });
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(widget["validationMessage"], {
      message: "A name is needed",
      severity: 3
    });
    assert.equal(widget.isDisposed, false);

    widget.value = "demo";
    widget.emit({ name: "onDidAccept" });
    assert.equal(await answered, "demo");
  });

  it("drops a validation that answers after newer text", async () => {
    const widget = widgetFor("createInputBox");
    const slow = Promise.withResolvers<string>();
    void native.askText({
      validate: text => (text === "slow" ? slow.promise : undefined)
    });
    widget.emit({
      name: "onDidChangeValue",
      value: "slow"
    });
    widget.emit({
      name: "onDidChangeValue",
      value: "fast"
    });
    await new Promise(resolve => setImmediate(resolve));
    slow.resolve("late");
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(widget["validationMessage"], undefined);
  });
});

describe("notify", () => {
  it("answers the value of the action pressed", async () => {
    fakeEditor.answers.set("showWarningMessage", (_message, _options, ...items: { title: string }[]) => items[1]);
    const answered = await native.notify({
      severity: "warning",
      message: "Delete it?",
      modal: true,
      actions: [
        {
          label: "Keep",
          value: "keep",
          isCloseAffordance: true
        },
        {
          label: "Delete",
          value: "delete"
        }
      ]
    });
    assert.equal(answered, "delete");
    const [call] = fakeEditor.calls;
    assert.deepEqual(call?.args.slice(0, 2), ["Delete it?", { modal: true }]);
  });
});

describe("runWithProgress", () => {
  it("reports the part of the percentage that is new", async () => {
    const increments: unknown[] = [];
    fakeEditor.answers.set("withProgress", (_options, task: (progress: unknown, token: unknown) => unknown) =>
      task({ report: (value: unknown) => increments.push(value) }, {})
    );
    const result = await native.runWithProgress({
      title: "Counting",
      place: native.Place.NOTIFICATION,
      async task(report) {
        report({
          percent: 30,
          message: "three"
        });
        report({ percent: 20 });
        report({ percent: 100 });
        return "done";
      }
    });
    assert.equal(result, "done");
    assert.deepEqual(increments, [
      {
        message: "three",
        increment: 30
      },
      {},
      { increment: 70 }
    ]);
    assert.deepEqual(fakeEditor.calls[0]?.args[0], {
      location: 15,
      title: "Counting",
      cancellable: false
    });
  });
});

describe("markdownTooltip, showStatus and createDataTree", () => {
  it("names the commands a tooltip may run, and no HTML", () => {
    const plain = native.markdownTooltip({ markdown: "$(info) hello" });
    assert.equal(plain.isTrusted, false);
    assert.equal(plain.supportHtml, false);
    const linked = native.markdownTooltip({
      markdown: "[x](command:a.b)",
      commands: ["a.b"]
    });
    assert.deepEqual(linked.isTrusted, { enabledCommands: ["a.b"] });
  });

  it("shows an icon, the text and the standing of a status bar item", () => {
    const item = JSON.parse("{}");
    native.showStatus({
      item,
      view: {
        iconId: "sync",
        text: "Syncing",
        standing: "warning",
        command: "a.sync"
      }
    });
    assert.equal(item["text"], "$(sync) Syncing");
    assert.equal(item["command"], "a.sync");
    assert.ok(item["backgroundColor"] !== undefined);
    native.showStatus({
      item,
      view: {
        text: "Idle"
      }
    });
    assert.equal(item["text"], "Idle");
    assert.equal(item["backgroundColor"], undefined);
  });

  it("makes tree items from node views, and redraws on refresh", async () => {
    const tree = native.createDataTree<{
      name: string;
      kids: string[];
    }>({
      roots: () => [
        {
          name: "root",
          kids: ["leaf"]
        }
      ],
      childrenOf: ({ kids }) =>
        kids.map(name => ({
          name,
          kids: []
        })),
      describe: ({ name, kids }) => ({
        id: name,
        label: name,
        iconId: "folder",
        contextValue: "node",
        children: kids.length > 0 ? "expanded" : "none"
      })
    });
    const roots = await tree.provider.getChildren();
    const root = roots?.[0];
    assert.ok(root !== undefined);
    const item = await tree.provider.getTreeItem(root);
    assert.equal(item.id, "root");
    assert.equal(item.collapsibleState, 2);
    assert.equal(item.contextValue, "node");
    const leaves = await tree.provider.getChildren(root);
    assert.equal(leaves?.[0]?.name, "leaf");

    const redrawn: unknown[] = [];
    tree.provider.onDidChangeTreeData?.(node => redrawn.push(node));
    tree.refresh(root);
    assert.deepEqual(redrawn, [root]);
    assert.equal(tree.provider.getParent, undefined);
  });

  it("colors icons, highlights labels, ticks checkboxes and names parents", async () => {
    const tree = native.createDataTree<string>({
      roots: () => ["row"],
      childrenOf: () => [],
      parentOf: () => undefined,
      describe: name => ({
        id: name,
        label: name,
        iconId: "circle-filled",
        iconColor: "charts.green",
        isHighlighted: true,
        isChecked: false
      })
    });
    const item = await tree.provider.getTreeItem("row");
    assert.deepEqual(item.label, {
      label: "row",
      highlights: [[0, 3]]
    });
    assert.equal(item.checkboxState, 0);
    assert.ok(item.iconPath !== undefined);
    assert.equal(await tree.provider.getParent?.("row"), undefined);
  });
});
