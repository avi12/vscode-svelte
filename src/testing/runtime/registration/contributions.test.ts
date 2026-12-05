import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { describe, it } from "node:test";

import type * as contributions from "#runtime/entrypoints/contributions.cjs";

const { checkContributions }: typeof contributions = createRequire(import.meta.url)(
  "#runtime/entrypoints/contributions.cjs"
);

describe("checkContributions", () => {
  it("accepts entrypoints whose contributions and activation events are in the manifest", () => {
    assert.deepEqual(
      checkContributions({
        manifest: {
          activationEvents: ["onUri", "onFileSystem:memfs", "onWebviewPanel:preview"],
          contributes: {
            commands: [{ command: "demo.run" }],
            menus: {
              "view/title": [{ command: "demo.run" }]
            },
            keybindings: [
              {
                command: "demo.run",
                key: "ctrl+k"
              }
            ],
            views: {
              explorer: [{ id: "demo.tree" }]
            },
            terminal: {
              profiles: [{ id: "demo.shell" }]
            },
            chatAgents: [{ id: "demo.chat" }]
          }
        },
        definitions: [
          {
            kind: "command",
            command: "demo.run"
          },
          {
            kind: "treeDataProvider",
            viewId: "demo.tree"
          },
          { kind: "uriHandler" },
          {
            kind: "fileSystemProvider",
            scheme: "memfs"
          },
          {
            kind: "webviewPanelSerializer",
            viewType: "preview"
          },
          {
            kind: "chatParticipant",
            id: "demo.chat"
          },
          {
            kind: "terminalProfileProvider",
            id: "demo.shell"
          },
          {
            kind: "languageFeature",
            feature: "registerHoverProvider"
          }
        ]
      }).filter(problem => !problem.includes("onTerminalProfile")),
      []
    );
  });

  it("says what a registration lacks: its contribution or its activation event", () => {
    assert.deepEqual(
      checkContributions({
        manifest: {
          activationEvents: [],
          contributes: {
            commands: [{ command: "demo.run" }]
          }
        },
        definitions: [
          {
            kind: "customEditorProvider",
            viewType: "demo.editor"
          },
          { kind: "uriHandler" },
          {
            kind: "notebookSerializer",
            notebookType: "demo-nb"
          }
        ]
      }),
      [
        'customEditorProvider "demo.editor" is not in contributes.customEditors, so VS Code never offers it',
        'notebookSerializer "demo-nb" is not in contributes.notebooks, so VS Code never offers it',
        'uriHandler needs "onUri" in activationEvents: VS Code does not generate it',
        'notebookSerializer needs "onNotebook:demo-nb" in activationEvents: VS Code does not generate it'
      ]
    );
  });

  it("flags a menu or keybinding of the extension's own command that nothing provides, and no other", () => {
    assert.deepEqual(
      checkContributions({
        manifest: {
          contributes: {
            commands: [{ command: "demo.run" }],
            menus: {
              "editor/title": [{ command: "demo.gone" }, { command: "workbench.action.files.save" }]
            },
            keybindings: [{ command: "demo.later" }]
          }
        },
        definitions: [
          {
            kind: "command",
            command: "demo.later"
          }
        ]
      }),
      ['menu editor/title runs "demo.gone", which is not in contributes.commands and no command entrypoint registers']
    );
  });

  it("takes the command of a UI entrypoint as provided, and wants a renderer's contribution", () => {
    assert.deepEqual(
      checkContributions({
        manifest: {
          contributes: {
            commands: [{ command: "demo.run" }],
            keybindings: [{ command: "demo.pick" }]
          }
        },
        definitions: [
          {
            kind: "quickPick",
            command: "demo.pick"
          },
          {
            kind: "rendererMessaging",
            rendererId: "demo.renderer"
          }
        ]
      }),
      ['rendererMessaging "demo.renderer" is not in contributes.notebookRenderer, so VS Code never offers it']
    );
  });
});
