// @ts-check
// How the entrypoints of the platform surfaces register: terminal links, decorations, debugging, notebooks, testing,
// source control, comments, the status bar and language servers
"use strict";
const { assignDefined } = require("./ui-registrations.cjs");

/** @typedef {import("../../entrypoint/platform-registrations.ts").PlatformEntrypoint["kind"]} PlatformKind */
/**
 * @template {PlatformKind} K
 * @typedef {import("./registrations.cjs").Register<K>} Register
 */

/** @type {{ [K in PlatformKind]: Register<K> }} */
const PLATFORM_REGISTRATIONS = {
  terminalLinkProvider: ({ vscode, definition: { createProvider }, context }) =>
    vscode.window.registerTerminalLinkProvider(createProvider(context)),
  fileDecorationProvider: ({ vscode, definition: { createProvider }, context }) =>
    vscode.window.registerFileDecorationProvider(createProvider(context)),
  debugAdapterDescriptorFactory: ({ vscode, definition: { debugType, createFactory }, context }) =>
    vscode.debug.registerDebugAdapterDescriptorFactory(debugType, createFactory(context)),
  debugConfigurationProvider: ({ vscode, definition: { debugType, createProvider, triggerKind }, context }) =>
    vscode.debug.registerDebugConfigurationProvider(debugType, createProvider(context), triggerKind),
  debugAdapterTrackerFactory: ({ vscode, definition: { debugType, createFactory }, context }) =>
    vscode.debug.registerDebugAdapterTrackerFactory(debugType, createFactory(context)),
  notebookCellStatusBarItemProvider: ({ vscode, definition: { notebookType, createProvider }, context }) =>
    vscode.notebooks.registerNotebookCellStatusBarItemProvider(notebookType, createProvider(context)),
  notebookController({ vscode, definition: { id, notebookType, label, handler, onController }, context }) {
    const controller = vscode.notebooks.createNotebookController(id, notebookType, label, handler);
    onController?.(controller, context);
    return controller;
  },
  testController({ vscode, definition: { id, label, onController }, context }) {
    const controller = vscode.tests.createTestController(id, label);
    onController?.(controller, context);
    return controller;
  },
  sourceControl({ vscode, definition: { id, label, rootUri, onSourceControl }, context }) {
    const control = vscode.scm.createSourceControl(id, label, rootUri);
    onSourceControl?.(control, context);
    return control;
  },
  commentController({ vscode, definition: { id, label, onController }, context }) {
    const controller = vscode.comments.createCommentController(id, label);
    onController?.(controller, context);
    return controller;
  },
  statusBarItem({ vscode, definition, context }) {
    const { id, name, alignment, priority, text, tooltip, command, isShown = true, onItem } = definition;
    const item = vscode.window.createStatusBarItem(id, alignment, priority);
    item.name = name;
    assignDefined({
      target: item,
      values: {
        text,
        tooltip,
        command
      }
    });

    // An item the live API hands over may still show, so a hidden one is hidden
    if (isShown) {
      item.show();
    } else {
      item.hide();
    }

    onItem?.(item, context);
    return item;
  },
  decorationType({ vscode, definition: { options, onDecorationType }, context }) {
    const type = vscode.window.createTextEditorDecorationType(options);
    onDecorationType(type, context);
    return type;
  },
  languageClient({ definition: { createClient }, context }) {
    const client = createClient(context);
    const started = client.start();
    // A client that fails to start is reported where the extension is, and stopping it afterwards is still safe
    started.catch(error => console.error("The language client did not start", error));
    return {
      dispose: () =>
        started.then(
          () => client.stop(),
          () => client.stop()
        )
    };
  },
  mcpServerDefinitionProvider: ({ vscode, definition: { id, createProvider }, context }) =>
    vscode.lm.registerMcpServerDefinitionProvider(id, createProvider(context)),
  languageModelChatProvider: ({ vscode, definition: { vendor, createProvider }, context }) =>
    vscode.lm.registerLanguageModelChatProvider(vendor, createProvider(context))
};

module.exports = { PLATFORM_REGISTRATIONS };
