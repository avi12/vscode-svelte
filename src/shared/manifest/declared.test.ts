import assert from "node:assert/strict";
import { test } from "node:test";

import { withDeclarations } from "./declared.ts";

const nothing = {
  commands: [],
  keybindings: [],
  settings: {},
  views: {},
  viewsContainers: {},
  menus: {}
};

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
