// The extension's own entry of the list: set aside to refresh the Extensions view, and handed over after a rename
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { pathToFileURL } from "node:url";

import { createPlanApplier } from "#runtime/companions/apply.cjs";
import { handOver, refreshListing } from "#runtime/companions/extensions/listing.cjs";
import { REFRESH_SUFFIX } from "#runtime/companions/files.cjs";

const OWN_ID = "me.sample";
const ADD_TIMEOUT_MILLISECONDS = 200;

interface Entry {
  identifier: { id: string };
  version: string;
}

function folder() {
  const extensions = mkdtempSync(path.join(tmpdir(), "vscode-svelte-listing-"));
  const list = path.join(extensions, "extensions.json");
  writeFileSync(
    list,
    JSON.stringify([
      {
        identifier: {
          id: OWN_ID
        },
        version: "1.0.0"
      }
    ])
  );
  writeFileSync(path.join(extensions, "package.json"), JSON.stringify({ version: "1.0.0" }));
  function entries() {
    const held: Entry[] = JSON.parse(readFileSync(list, "utf8"));
    return held;
  }
  function version() {
    return JSON.parse(readFileSync(path.join(extensions, "package.json"), "utf8")).version;
  }
  return {
    extensions,
    list,
    entries,
    version
  };
}

const successor = {
  id: "me.renamed",
  version: "1.0.0",
  location: path.join(tmpdir(), "me.renamed-1.0.0")
};

describe("the extension's own listing", () => {
  it("takes another version for a moment and ends on the one it began with", async () => {
    const { extensions, list, entries, version } = folder();
    const seen: unknown[] = [];
    await refreshListing({
      list,
      extensionPath: extensions,
      id: OWN_ID,
      async settle() {
        seen.push(version(), entries()[0]?.version);
      }
    });
    assert.deepEqual(seen, [`1.0.0${REFRESH_SUFFIX}`, `1.0.0${REFRESH_SUFFIX}`]);
    assert.equal(version(), "1.0.0");
    assert.equal(entries()[0]?.version, "1.0.0");
  });

  function vscode({ list, isAdding, ran = [] }: { list: string; isAdding: boolean; ran?: string[] }) {
    return Object({
      commands: {
        async executeCommand(command: string) {
          ran.push(command);
        }
      },
      extensions: {
        getExtension(id: string) {
          const isListed = isAdding && readFileSync(list, "utf8").includes(id);
          return isListed ? {} : undefined;
        }
      },
      Uri: {
        file: (file: string) => ({ toJSON: () => ({ path: pathToFileURL(file).pathname }) })
      }
    });
  }

  it("gives its place to the successor of a rename, once", async () => {
    const { list, entries } = folder();
    const ran: string[] = [];
    const parts = {
      vscode: vscode({
        list,
        isAdding: true,
        ran
      }),
      list,
      ownId: OWN_ID,
      successor,
      async settle() {}
    };
    assert.equal(await handOver(parts), true);
    assert.deepEqual(
      entries().map(entry => entry.identifier.id),
      [successor.id]
    );
    assert.equal(await handOver(parts), false);
    // The Extensions view drops the old row without its search being run by hand
    assert.deepEqual(ran, ["workbench.extensions.action.refreshExtension"]);
  });

  it("keeps both listed when VS Code does not add the successor", async () => {
    const { list, entries } = folder();
    await assert.rejects(
      handOver({
        vscode: vscode({
          list,
          isAdding: false
        }),
        list,
        ownId: OWN_ID,
        successor,
        timeout: ADD_TIMEOUT_MILLISECONDS
      }),
      /did not add me\.renamed/u
    );
    assert.equal(entries().length, 2);
  });
});

describe("a renamed extension", () => {
  it("gives up its registrations once, before its successor is added", async () => {
    const steps: string[] = [];
    const plan = {
      prefix: "me.sample-hot-",
      overlapping: [],
      contributes: {},
      extensions: [],
      successor
    };
    const reconcile = createPlanApplier({
      vscode: Object({}),
      context: {},
      visibleViews: () => [],
      log() {},
      onAdded() {},
      readPlan: () => JSON.stringify(plan),
      io: Object({
        readList: async () => [],
        async changeList() {},
        async handOver() {
          steps.push("hand over");
          return true;
        }
      }),
      release: async id => steps.push(`release for ${id}`)
    });
    await reconcile();
    await reconcile.handOver();
    await reconcile.handOver();
    assert.deepEqual(steps, [`release for ${successor.id}`, "hand over", "hand over"]);
  });

  it("hands over at once, whatever views are open: they go to the successor with their pages", async () => {
    const steps: string[] = [];
    const plan = {
      prefix: "me.sample-hot-",
      overlapping: [],
      contributes: {},
      extensions: [],
      successor: {
        id: "me.renamed",
        version: "1.0.0",
        location: "renamed"
      }
    };
    const reconcile = createPlanApplier({
      vscode: Object({}),
      context: {},
      visibleViews: () => [],
      log() {},
      onAdded() {},
      readPlan: () => JSON.stringify(plan),
      io: Object({
        readList: async () => [],
        async changeList() {},
        async handOver() {
          steps.push("hand over");
          return true;
        }
      }),
      release: async () => steps.push("release")
    });
    await reconcile();
    await reconcile.handOver();
    assert.deepEqual(steps, ["release", "hand over"]);
    assert.notEqual(reconcile.current(), undefined);
  });
});

describe("a rename of the extension", () => {
  it("touches no companion: the plan keeps their ids, so no view closes", async () => {
    const companion = {
      id: "me.sample-hot-views-0001",
      version: "0.0.1",
      location: "hot/views",
      views: ["hot.sidebar"]
    };
    const lists: string[] = [];
    const plan = {
      prefix: "me.sample-hot-",
      overlapping: [],
      contributes: {},
      extensions: [companion],
      successor: {
        id: "me.renamed",
        version: "1.0.0",
        location: "renamed"
      }
    };
    const reconcile = createPlanApplier({
      vscode: Object({
        extensions: {
          getExtension: () => ({})
        }
      }),
      context: {},
      visibleViews: () => ["hot.sidebar"],
      log() {},
      onAdded: views => lists.push(`added ${views.join()}`),
      readPlan: () => JSON.stringify(plan),
      io: Object({
        readList: async () => [
          {
            identifier: {
              id: companion.id
            }
          }
        ],
        async changeList() {
          lists.push("changed the list");
        },
        async handOver() {
          return true;
        }
      }),
      async release() {}
    });
    await reconcile();
    await reconcile.handOver();
    assert.deepEqual(lists, []);
  });
});

describe("the Markdown contribution", () => {
  it("stays in what VS Code reads, and only its coming or going refreshes the preview", async () => {
    const run: string[] = [];
    const description: Record<string, unknown> = {};
    let plan = "";
    const apply = createPlanApplier(
      Object({
        vscode: {
          extensions: {
            getExtension: () => undefined
          },
          commands: {
            executeCommand: async (command: string) => run.push(command)
          }
        },
        context: {
          extension: {
            id: OWN_ID,
            packageJSON: description
          }
        },
        visibleViews: () => [],
        log() {},
        onAdded() {},
        readPlan: () => plan,
        io: {}
      })
    );
    const seen: number[] = [];
    for (const [revision, contributes] of [{}, { "markdown.markdownItPlugins": true }, {}, {}].entries()) {
      plan = JSON.stringify({
        revision,
        contributes,
        extensions: []
      });
      await apply();
      seen.push(run.filter(command => command === "markdown.api.reloadPlugins").length);
      assert.deepEqual(description["contributes"], { "markdown.markdownItPlugins": true });
    }
    assert.deepEqual(seen, [0, 1, 2, 2]);
  });
});
