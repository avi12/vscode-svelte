import assert from "node:assert/strict";
import { test } from "node:test";

import { withDeclarations } from "./declared.ts";
import { NOTHING_DECLARED as nothing } from "./nothing-declared.ts";

test("views, containers and menu entries join the hand-written ones, move with their declaration and leave", () => {
  const source = {
    contributes: {
      views: {
        explorer: [
          {
            id: "sample.hand",
            name: "Hand"
          }
        ]
      },
      menus: {
        "view/title": [
          {
            command: "sample.hand",
            group: "navigation"
          }
        ]
      }
    }
  };
  const first = withDeclarations({
    source,
    declared: {
      ...nothing,
      commands: [
        {
          command: "sample.refresh",
          title: "Refresh",
          icon: "$(refresh)"
        }
      ],
      views: {
        sample: [
          {
            id: "sample.tree",
            name: "Tree"
          }
        ]
      },
      viewsContainers: {
        activitybar: [
          {
            id: "sample",
            title: "Sample",
            icon: "$(beaker)"
          }
        ]
      },
      menus: {
        "view/title": [
          {
            command: "sample.refresh",
            when: "view == sample.tree",
            group: "navigation"
          }
        ]
      }
    }
  });
  assert.deepEqual(first?.["contributes"].views, {
    explorer: [
      {
        id: "sample.hand",
        name: "Hand"
      }
    ],
    sample: [
      {
        id: "sample.tree",
        name: "Tree"
      }
    ]
  });
  assert.deepEqual(first?.["contributes"].viewsContainers, {
    activitybar: [
      {
        id: "sample",
        title: "Sample",
        icon: "$(beaker)"
      }
    ]
  });
  assert.deepEqual(first?.["contributes"].menus, {
    "view/title": [
      {
        command: "sample.hand",
        group: "navigation"
      },
      {
        command: "sample.refresh",
        when: "view == sample.tree",
        group: "navigation"
      }
    ]
  });
  assert.deepEqual(first?.["vscodeSvelte"].menus, ["view/title | sample.refresh | view == sample.tree | navigation"]);

  // The view moves to the explorer, the entry's group changes and the icon is no longer declared
  const moved = withDeclarations({
    source: first,
    declared: {
      ...nothing,
      commands: [
        {
          command: "sample.refresh",
          title: "Refresh"
        }
      ],
      views: {
        explorer: [
          {
            id: "sample.tree",
            name: "Tree v2"
          }
        ]
      },
      menus: {
        "view/title": [
          {
            command: "sample.refresh",
            when: "view == sample.tree",
            group: "inline"
          }
        ]
      }
    }
  });
  assert.deepEqual(moved?.["contributes"].views, {
    explorer: [
      {
        id: "sample.hand",
        name: "Hand"
      },
      {
        id: "sample.tree",
        name: "Tree v2"
      }
    ]
  });
  assert.equal(moved?.["contributes"].viewsContainers, undefined);
  assert.deepEqual(moved?.["contributes"].menus["view/title"], [
    {
      command: "sample.hand",
      group: "navigation"
    },
    {
      command: "sample.refresh",
      when: "view == sample.tree",
      group: "inline"
    }
  ]);
  assert.deepEqual(moved?.["contributes"].commands, [
    {
      command: "sample.refresh",
      title: "Refresh"
    }
  ]);

  const removed = withDeclarations({
    source: moved,
    declared: nothing
  });
  assert.deepEqual(JSON.parse(JSON.stringify(removed?.["contributes"])), source.contributes);
});
