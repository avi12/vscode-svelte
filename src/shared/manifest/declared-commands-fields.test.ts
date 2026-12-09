import assert from "node:assert/strict";
import { test } from "node:test";

import { withDeclarations } from "./declared.ts";
import { NOTHING_DECLARED as nothing } from "./nothing-declared.ts";

test("hand-written fields and other shortcuts of a declared command stay", () => {
  const source = {
    contributes: {
      commands: [
        {
          command: "sample.greet",
          title: "Old",
          icon: "$(add)"
        }
      ],
      keybindings: [
        {
          command: "sample.greet",
          key: "f5"
        }
      ]
    }
  };
  const declared = withDeclarations({
    source,
    declared: {
      ...nothing,
      commands: [
        {
          command: "sample.greet",
          title: "Greet"
        }
      ],
      keybindings: [
        {
          command: "sample.greet",
          key: "ctrl+alt+g"
        }
      ],
      settings: {}
    }
  });
  assert.deepEqual(declared?.["contributes"], {
    commands: [
      {
        command: "sample.greet",
        title: "Greet",
        icon: "$(add)"
      }
    ],
    keybindings: [
      {
        command: "sample.greet",
        key: "f5"
      },
      {
        command: "sample.greet",
        key: "ctrl+alt+g"
      }
    ],
    views: undefined,
    viewsContainers: undefined,
    menus: undefined,
    configuration: undefined
  });
  const removed = withDeclarations({
    source: declared,
    declared: nothing
  });
  assert.deepEqual(JSON.parse(JSON.stringify(removed?.["contributes"])), {
    keybindings: [
      {
        command: "sample.greet",
        key: "f5"
      }
    ]
  });
});

test("a hand-written icon of a declared command stays", () => {
  const declared = withDeclarations({
    source: {
      contributes: {
        commands: [
          {
            command: "sample.greet",
            title: "Old",
            icon: "$(add)"
          }
        ]
      }
    },
    declared: {
      ...nothing,
      commands: [
        {
          command: "sample.greet",
          title: "Greet"
        }
      ]
    }
  });
  assert.deepEqual(declared?.["contributes"].commands, [
    {
      command: "sample.greet",
      title: "Greet",
      icon: "$(add)"
    }
  ]);
});

test("custom editors, notebooks and activation events leave with the entrypoint that declared them", () => {
  const source = {
    activationEvents: ["workspaceContains:*.sample"],
    contributes: {
      notebooks: [
        {
          type: "hand",
          displayName: "Hand"
        }
      ]
    }
  };
  const declared = withDeclarations({
    source,
    declared: {
      ...nothing,
      customEditors: [{ viewType: "sample.editor" }],
      notebooks: [{ type: "sample" }],
      activationEvents: ["onUri"]
    }
  });
  assert.deepEqual(declared?.["activationEvents"], ["workspaceContains:*.sample", "onUri"]);
  assert.deepEqual(declared?.["contributes"].customEditors, [{ viewType: "sample.editor" }]);
  const removed = withDeclarations({
    source: declared,
    declared: nothing
  });
  assert.deepEqual(removed?.["activationEvents"], ["workspaceContains:*.sample"]);
  assert.equal(removed?.["contributes"].customEditors, undefined);
  assert.deepEqual(removed?.["contributes"].notebooks, source.contributes.notebooks);
});
