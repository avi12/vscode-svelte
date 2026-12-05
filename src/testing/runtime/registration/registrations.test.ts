import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { describe, it } from "node:test";

import { EntrypointKind } from "#entrypoint/kinds.ts";
import type * as lifecycle from "#runtime/entrypoints/lifecycle.cjs";
import type * as registrations from "#runtime/entrypoints/registrations.cjs";

const load = createRequire(import.meta.url);
const { activateEntrypoint, definitionOf }: typeof lifecycle = load("#runtime/entrypoints/lifecycle.cjs");
const { REGISTRATIONS }: typeof registrations = load("#runtime/entrypoints/registrations.cjs");

/** A `vscode` module whose every function records its call and answers a disposable. */
function recordingVscode() {
  const calls: string[] = [];
  function namespace(name: string) {
    return new Proxy(
      {},
      {
        get: (_target, member) => () => {
          calls.push(`${name}.${String(member)}`);
          // Like an item or controller: any member is a function, and a property can be set
          return new Proxy({ dispose() {} }, { get: (target, name) => Object(target)[name] ?? (() => {}) });
        }
      }
    );
  }
  const vscode = JSON.parse("{}");
  Object.setPrototypeOf(vscode, new Proxy({}, { get: (_target, name) => namespace(String(name)) }));
  return {
    vscode,
    calls
  };
}

const FUNCTIONS = {
  command: "commands.registerCommand",
  webviewViewProvider: "window.registerWebviewViewProvider",
  customEditorProvider: "window.registerCustomEditorProvider",
  treeDataProvider: "window.createTreeView",
  webviewPanelSerializer: "window.registerWebviewPanelSerializer",
  uriHandler: "window.registerUriHandler",
  textDocumentContentProvider: "workspace.registerTextDocumentContentProvider",
  fileSystemProvider: "workspace.registerFileSystemProvider",
  notebookSerializer: "workspace.registerNotebookSerializer",
  taskProvider: "tasks.registerTaskProvider",
  terminalProfileProvider: "window.registerTerminalProfileProvider",
  authenticationProvider: "authentication.registerAuthenticationProvider",
  languageModelTool: "lm.registerTool",
  chatParticipant: "chat.createChatParticipant",
  workspaceSymbolProvider: "languages.registerWorkspaceSymbolProvider",
  terminalLinkProvider: "window.registerTerminalLinkProvider",
  fileDecorationProvider: "window.registerFileDecorationProvider",
  debugAdapterDescriptorFactory: "debug.registerDebugAdapterDescriptorFactory",
  debugConfigurationProvider: "debug.registerDebugConfigurationProvider",
  debugAdapterTrackerFactory: "debug.registerDebugAdapterTrackerFactory",
  notebookCellStatusBarItemProvider: "notebooks.registerNotebookCellStatusBarItemProvider",
  notebookController: "notebooks.createNotebookController",
  testController: "tests.createTestController",
  sourceControl: "scm.createSourceControl",
  commentController: "comments.createCommentController",
  statusBarItem: "window.createStatusBarItem",
  decorationType: "window.createTextEditorDecorationType",
  mcpServerDefinitionProvider: "lm.registerMcpServerDefinitionProvider",
  languageModelChatProvider: "lm.registerLanguageModelChatProvider",
  textEditorCommand: "commands.registerTextEditorCommand",
  terminal: "commands.registerCommand",
  quickPick: "commands.registerCommand",
  inputBox: "commands.registerCommand",
  outputChannel: "window.createOutputChannel",
  logOutputChannel: "window.createOutputChannel",
  languageStatusItem: "languages.createLanguageStatusItem",
  fileSystemWatcher: "workspace.createFileSystemWatcher",
  diagnosticCollection: "languages.createDiagnosticCollection",
  telemetryLogger: "env.createTelemetryLogger",
  rendererMessaging: "notebooks.createRendererMessaging"
};

describe("registration entrypoints", () => {
  it("registers every kind but the extension's own", () => {
    const registered = Object.values(EntrypointKind).filter(kind => kind !== EntrypointKind.EXTENSION);
    assert.deepEqual(Object.keys(REGISTRATIONS).toSorted(), registered.toSorted());
  });

  for (const [kind, called] of Object.entries(FUNCTIONS)) {
    it(`registers a ${kind} with ${called}, disposed with its context`, async () => {
      const { vscode, calls } = recordingVscode();
      const subscriptions: unknown[] = [];
      const definition = definitionOf({
        name: kind,
        exported: {
          default: {
            kind,
            createProvider: () => ({}),
            createSerializer: () => ({}),
            createHandler: () => ({}),
            createTool: () => ({}),
            createFactory: () => ({}),
            createSender: () => ({}),
            onDecorationType() {},
            onChannel() {},
            onCollection() {},
            onLogger() {}
          }
        }
      });
      const context = JSON.parse("{}");
      context.subscriptions = subscriptions;
      await activateEntrypoint({
        vscode,
        definition,
        context
      });
      assert.deepEqual(calls, [called]);
      assert.equal(subscriptions.length, 1);
    });
  }

  it("registers a language feature with the languages function it names, passing the extra arguments", async () => {
    const { vscode, calls } = recordingVscode();
    const subscriptions: unknown[] = [];
    const context = JSON.parse("{}");
    context.subscriptions = subscriptions;
    await activateEntrypoint({
      vscode,
      definition: definitionOf({
        name: "completions",
        exported: {
          default: {
            kind: "languageFeature",
            feature: "registerCompletionItemProvider",
            selector: "markdown",
            createProvider: () => ({}),
            extra: [".", ":"]
          }
        }
      }),
      context
    });
    assert.deepEqual(calls, ["languages.registerCompletionItemProvider"]);
    assert.equal(subscriptions.length, 1);
  });

  it("refuses a language feature this VS Code does not have", () => {
    const vscode = {
      languages: {}
    };
    const context = JSON.parse("{}");
    context.subscriptions = [];
    assert.throws(
      () =>
        REGISTRATIONS.languageFeature({
          vscode: JSON.parse(JSON.stringify(vscode)),
          definition: Object.assign(
            JSON.parse('{ "kind": "languageFeature", "feature": "registerNothing", "selector": "x" }'),
            {
              createProvider: () => ({})
            }
          ),
          context
        }),
      /no languages.registerNothing/u
    );
  });

  it("stops a language client when its subscription is disposed, even one that did not start", async () => {
    const events: string[] = [];
    const subscriptions: { dispose(): unknown }[] = [];
    const context = JSON.parse("{}");
    context.subscriptions = subscriptions;
    const failing = definitionOf({
      name: "client",
      exported: {
        default: {
          kind: "languageClient",
          createClient: () => ({
            start: () => Promise.reject(new Error("no server")),
            async stop() {
              events.push("stop");
            }
          })
        }
      }
    });
    const quiet = console.error;
    console.error = () => {};
    try {
      await activateEntrypoint({
        vscode: JSON.parse("{}"),
        definition: failing,
        context
      });
      await subscriptions[0]?.dispose();
    } finally {
      console.error = quiet;
    }
    assert.deepEqual(events, ["stop"]);
  });

  it("shows a status bar item with what it is given", async () => {
    const shown: string[] = [];
    const item = {
      show: () => shown.push("show"),
      hide() {},
      dispose() {}
    };
    const vscode = JSON.parse("{}");
    vscode.window = { createStatusBarItem: () => item };
    const subscriptions: unknown[] = [];
    const context = JSON.parse("{}");
    context.subscriptions = subscriptions;
    await activateEntrypoint({
      vscode,
      definition: definitionOf({
        name: "status",
        exported: {
          default: {
            kind: "statusBarItem",
            id: "a.b",
            name: "Ab",
            text: "$(zap) Ab",
            command: "a.b"
          }
        }
      }),
      context
    });
    assert.deepEqual(item, {
      show: item.show,
      hide: item.hide,
      dispose: item.dispose,
      name: "Ab",
      text: "$(zap) Ab",
      command: "a.b"
    });
    assert.deepEqual(shown, ["show"]);
  });
});
