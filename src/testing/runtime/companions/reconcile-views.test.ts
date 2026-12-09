import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createReconciler } from "#runtime/companions/extensions/reconcile.cjs";

const PREFIX = "me.sample-hot-";
const TIMEOUT_MILLISECONDS = 200;

interface Held {
  views?: Record<string, string[]>;
  containers?: string[];
}

/** A companion as the plan lists it. */
function companion({ part, held = {} }: { part: string; held?: Held }) {
  const views = Object.values(held.views ?? {}).flat();
  return {
    id: `${PREFIX}${part}`,
    version: "0.0.1",
    location: `/hot/${part}`,
    views,
    containers: held.containers ?? [],
    viewContainers: Object.keys(held.views ?? {}),
    touch: [],
    isAfterOthers: false
  };
}

/** The manifest VS Code reports for a companion. */
function manifestOf(held: Held) {
  return {
    contributes: {
      views: Object.fromEntries(
        Object.entries(held.views ?? {}).map(([container, ids]) => [container, ids.map(id => ({ id }))])
      ),
      viewsContainers: {
        activitybar: (held.containers ?? []).map(id => ({ id }))
      }
    }
  };
}

/** A VS Code that follows its list, which records each step as the ids it then lists. */
function rig({
  installed,
  wanted,
  keepalives = {}
}: {
  installed: Record<string, Held>;
  wanted: ReturnType<typeof companion>[];
  keepalives?: Record<string, ReturnType<typeof companion>>;
}) {
  const holds = new Map<string, Held>(Object.entries(installed).map(([part, held]) => [`${PREFIX}${part}`, held]));
  for (const { id, views, containers, viewContainers } of [...wanted, ...Object.values(keepalives)]) {
    if (!holds.has(id)) {
      holds.set(id, {
        views: Object.fromEntries(viewContainers.map(container => [container, views])),
        containers
      });
    }
  }
  let list = Object.keys(installed).map(part => ({
    identifier: {
      id: `${PREFIX}${part}`
    }
  }));
  const steps: string[][] = [];
  const vscode = {
    extensions: {
      getExtension(id: string) {
        const found = holds.get(id);
        return list.some(entry => entry.identifier.id === id) ? { packageJSON: manifestOf(found ?? {}) } : undefined;
      }
    },
    commands: {
      executeCommand: async () => undefined
    },
    workspace: {
      getConfiguration: () => ({ inspect: () => undefined })
    },
    Uri: {
      file: (file: string) => ({ toJSON: () => file })
    }
  };
  const files = {
    readList: async () => list,
    async changeList(
      change: (
        list: {
          identifier: { id: string };
        }[]
      ) => {
        identifier: { id: string };
      }[]
    ) {
      list = change(list);
      steps.push(list.map(entry => entry.identifier.id.replace(PREFIX, "")));
    },
    touch: async () => undefined,
    locate: (location: string) => location
  };
  const plan = {
    prefix: PREFIX,
    overlapping: [],
    contributes: {},
    extensions: wanted,
    keepalives
  };
  const reconciler = createReconciler({
    vscode: Object(vscode),
    io: Object(files),
    visibleViews: () => [],
    timeout: TIMEOUT_MILLISECONDS
  });
  return {
    plan: Object(plan),
    reconciler,
    steps,
    listed: () => list.map(entry => entry.identifier.id.replace(PREFIX, ""))
  };
}

const keepalive = companion({
  part: "keepalive-box",
  held: {
    views: {
      box: ["keep"]
    }
  }
});

describe("the swap of views and view containers", () => {
  it("leaves the container companion where it is when only a view changes", async () => {
    const container = companion({
      part: "box",
      held: {
        containers: ["box"]
      }
    });
    const next = companion({
      part: "view-one-2",
      held: {
        views: {
          box: ["one"]
        }
      }
    });
    const { plan, reconciler, steps, listed } = rig({
      installed: {
        box: {
          containers: ["box"]
        },
        "view-one-1": {
          views: {
            box: ["one"]
          }
        },
        "view-two": {
          views: {
            box: ["two"]
          }
        }
      },
      wanted: [
        container,
        next,
        companion({
          part: "view-two",
          held: {
            views: {
              box: ["two"]
            }
          }
        })
      ],
      keepalives: {
        box: keepalive
      }
    });
    const { removed } = await reconciler.reconcile(plan);
    assert.deepEqual(removed, [`${PREFIX}view-one-1`]);
    assert.ok(steps.every(step => step.includes("box")));
    assert.deepEqual(listed().sort(), ["box", "view-one-2", "view-two"]);
  });

  it("removes the old view before the new one with the same id is added", async () => {
    const { plan, reconciler, steps } = rig({
      installed: {
        "view-one-1": {
          views: {
            box: ["one"]
          }
        },
        "view-two": {
          views: {
            box: ["two"]
          }
        }
      },
      wanted: [
        companion({
          part: "view-one-2",
          held: {
            views: {
              box: ["one"]
            }
          }
        }),
        companion({
          part: "view-two",
          held: {
            views: {
              box: ["two"]
            }
          }
        })
      ]
    });
    await reconciler.reconcile(plan);
    assert.deepEqual(steps, [["view-two"], ["view-two", "view-one-2"]]);
  });

  it("adds a view with a new id before the old one is removed", async () => {
    const { plan, reconciler, steps } = rig({
      installed: {
        "view-old": {
          views: {
            box: ["old"]
          }
        }
      },
      wanted: [
        companion({
          part: "view-new",
          held: {
            views: {
              box: ["new"]
            }
          }
        })
      ]
    });
    await reconciler.reconcile(plan);
    assert.deepEqual(steps, [["view-old", "view-new"], ["view-new"]]);
  });

  it("holds a keepalive view in a container whose last view is swapped, and drops it after", async () => {
    const { plan, reconciler, steps, listed } = rig({
      installed: {
        box: {
          containers: ["box"]
        },
        "view-one-1": {
          views: {
            box: ["one"]
          }
        }
      },
      wanted: [
        companion({
          part: "box",
          held: {
            containers: ["box"]
          }
        }),
        companion({
          part: "view-one-2",
          held: {
            views: {
              box: ["one"]
            }
          }
        })
      ],
      keepalives: {
        box: keepalive
      }
    });
    await reconciler.reconcile(plan);
    assert.deepEqual(steps, [
      ["box", "view-one-1", "keepalive-box"],
      ["box", "keepalive-box"],
      ["box", "keepalive-box", "view-one-2"],
      ["box", "view-one-2"]
    ]);
    assert.deepEqual(listed(), ["box", "view-one-2"]);
  });

  it("replaces a container and its views of an older version in two steps", async () => {
    const { plan, reconciler, steps } = rig({
      installed: {
        "container-box-1": {
          containers: ["box"],
          views: {
            box: ["one"]
          }
        }
      },
      wanted: [
        companion({
          part: "viewcontainer-box-2",
          held: {
            containers: ["box"]
          }
        }),
        companion({
          part: "view-one-2",
          held: {
            views: {
              box: ["one"]
            }
          }
        })
      ],
      keepalives: {
        box: keepalive
      }
    });
    const { removed } = await reconciler.reconcile(plan);
    assert.deepEqual(removed, [`${PREFIX}container-box-1`]);
    assert.deepEqual(steps, [[], ["viewcontainer-box-2", "view-one-2"]]);
  });

  it("recreates a container only when its own companion changes, and its views with it, which VS Code leaves behind", async () => {
    const { plan, reconciler, steps } = rig({
      installed: {
        "viewcontainer-box-1": {
          containers: ["box"]
        },
        "view-one": {
          views: {
            box: ["one"]
          }
        }
      },
      wanted: [
        companion({
          part: "viewcontainer-box-2",
          held: {
            containers: ["box"]
          }
        }),
        companion({
          part: "view-one",
          held: {
            views: {
              box: ["one"]
            }
          }
        })
      ],
      keepalives: {
        box: keepalive
      }
    });
    await reconciler.reconcile(plan);
    assert.deepEqual(steps, [[], ["viewcontainer-box-2", "view-one"]]);
  });
});
