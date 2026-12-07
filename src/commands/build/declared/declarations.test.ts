import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

import { devConfigSchema } from "#shared/config.ts";

import { syncDeclarations } from "./declarations.ts";
import { declarationsOf } from "./entries.ts";

test("an entrypoint that uses vscode while loading still declares its contributions", async context => {
  const root = mkdtempSync(path.join(tmpdir(), "declarations-"));
  context.after(() =>
    rmSync(root, {
      recursive: true,
      force: true
    })
  );
  mkdirSync(path.join(root, "entrypoints"));
  writeFileSync(path.join(root, "package.json"), JSON.stringify({ name: "sample" }));
  writeFileSync(
    path.join(root, "entrypoints/greet.ts"),
    [
      'import { ColorThemeKind, EventEmitter, ThemeIcon } from "vscode";',
      "const changed = new EventEmitter();",
      "class Icon extends ThemeIcon {}",
      "export default {",
      '  kind: "command",',
      '  command: "sample.greet",',
      '  title: "Greet",',
      "  light: ColorThemeKind.Light,",
      "  changed: changed.event,",
      "  Icon",
      "};",
      ""
    ].join("\n")
  );

  const { skipped } = await syncDeclarations({
    root,
    config: devConfigSchema.parse({})
  });

  assert.equal(skipped, undefined);
  const manifest = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
  assert.deepEqual(manifest.contributes.commands, [
    {
      command: "sample.greet",
      title: "Greet"
    }
  ]);
});

test("views, view containers and menus are declared beside their providers and commands", () => {
  const view = {
    name: "Tree",
    container: "sample",
    when: "true"
  };
  const declared = declarationsOf([
    {
      kind: "viewContainer",
      id: "sample",
      title: "Sample",
      icon: "$(beaker)",
      location: "activitybar"
    },
    {
      kind: "treeDataProvider",
      viewId: "sample.tree",
      view
    },
    {
      kind: "webviewViewProvider",
      viewId: "sample.page",
      view: {
        name: "Page",
        container: "explorer"
      }
    },
    {
      kind: "treeDataProvider",
      viewId: "sample.bare"
    },
    {
      kind: "command",
      command: "sample.refresh",
      title: "Refresh",
      icon: "$(refresh)",
      menus: {
        commandPalette: {
          when: "false"
        },
        "view/title": [
          {
            when: "view == sample.tree",
            group: "navigation"
          },
          { group: "more" }
        ]
      }
    }
  ]);
  assert.deepEqual(declared.viewsContainers, {
    activitybar: [
      {
        id: "sample",
        title: "Sample",
        icon: "$(beaker)"
      }
    ]
  });
  assert.deepEqual(declared.views, {
    sample: [
      {
        id: "sample.tree",
        name: "Tree",
        when: "true"
      }
    ],
    explorer: [
      {
        id: "sample.page",
        name: "Page",
        type: "webview"
      }
    ]
  });
  assert.deepEqual(declared.commands, [
    {
      command: "sample.refresh",
      title: "Refresh",
      icon: "$(refresh)"
    }
  ]);
  assert.deepEqual(declared.menus, {
    commandPalette: [
      {
        command: "sample.refresh",
        when: "false"
      }
    ],
    "view/title": [
      {
        command: "sample.refresh",
        when: "view == sample.tree",
        group: "navigation"
      },
      {
        command: "sample.refresh",
        group: "more"
      }
    ]
  });
});

test("a view, a container or a menu entry declared twice stops the build", () => {
  const tree = {
    kind: "treeDataProvider",
    viewId: "sample.tree",
    view: {
      name: "Tree",
      container: "explorer"
    }
  };
  assert.throws(() => declarationsOf([tree, { ...tree }]), /view sample\.tree/u);
  const box = {
    kind: "viewContainer",
    id: "box",
    title: "Box",
    icon: "$(beaker)",
    location: "panel"
  };
  assert.throws(
    () =>
      declarationsOf([
        box,
        {
          ...box,
          location: "activitybar"
        }
      ]),
    /view container box/u
  );
  assert.throws(
    () =>
      declarationsOf([
        {
          kind: "command",
          command: "sample.go",
          menus: {
            "editor/title": [{ group: "navigation" }, { group: "navigation" }]
          }
        }
      ]),
    /menu entry/u
  );
  assert.throws(() =>
    declarationsOf([
      {
        kind: "command",
        command: "sample.go",
        menus: {
          nowhere: {}
        }
      }
    ])
  );
});

test("editors, notebooks and the events VS Code makes none for come from the entrypoints", () => {
  const editor = {
    displayName: "Sample",
    selector: [{ filenamePattern: "*.sample" }]
  };
  const declared = declarationsOf([
    {
      kind: "customEditorProvider",
      viewType: "sample.editor",
      editor
    },
    {
      kind: "notebookSerializer",
      notebookType: "sample",
      notebook: editor
    },
    { kind: "uriHandler" },
    {
      kind: "fileSystemProvider",
      scheme: "mem"
    }
  ]);
  assert.deepEqual(declared.customEditors, [
    {
      viewType: "sample.editor",
      ...editor
    }
  ]);
  assert.deepEqual(declared.notebooks, [
    {
      type: "sample",
      ...editor
    }
  ]);
  assert.deepEqual(declared.activationEvents, ["onUri", "onFileSystem:mem"]);
});
