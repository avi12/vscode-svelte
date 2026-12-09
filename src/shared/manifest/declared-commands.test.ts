import assert from "node:assert/strict";
import { test } from "node:test";

import { withDeclarations } from "./declared.ts";
import { NOTHING_DECLARED as nothing } from "./nothing-declared.ts";

test("declarations are written beside the hand-written contributions, and leave with their declaration", () => {
  const source = {
    name: "sample",
    contributes: {
      commands: [
        {
          command: "sample.hand",
          title: "Hand"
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
      settings: {
        "sample.name": {
          type: "string",
          default: "you"
        }
      }
    }
  });
  assert.deepEqual(declared?.["contributes"], {
    commands: [
      {
        command: "sample.hand",
        title: "Hand"
      },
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
    views: undefined,
    viewsContainers: undefined,
    menus: undefined,
    configuration: {
      title: "sample",
      properties: {
        "sample.name": {
          type: "string",
          default: "you"
        }
      }
    }
  });

  const removed = withDeclarations({
    source: declared,
    declared: nothing
  });
  assert.deepEqual(JSON.parse(JSON.stringify(removed?.["contributes"])), source.contributes);
});

test("a manifest nothing was declared for is left alone", () => {
  assert.equal(
    withDeclarations({
      source: {
        name: "sample"
      },
      declared: nothing
    }),
    null
  );
});
