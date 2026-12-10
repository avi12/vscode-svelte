// How the entrypoints that listen or report register: events, file system watchers, diagnostics, telemetry and notebook
// renderer messages

import type { ListenerEntrypoint } from "#entrypoint/registrations/listeners.ts";

import type { Register as registrationsRegister } from "./registrations.ts";

type ListenerKind = ListenerEntrypoint["kind"];
type Register<Kind extends ListenerKind> = registrationsRegister<Kind>;

const WATCHER_EVENTS = ["onDidCreate", "onDidChange", "onDidDelete"] as const;

export const LISTENER_REGISTRATIONS: { [Kind in ListenerKind]: Register<Kind> } = {
  eventListener({ definition: { getEvent, listener }, context }) {
    const subscribe = getEvent(context);
    return subscribe(value => listener(value, context));
  },
  fileSystemWatcher({ vscode, definition, context }) {
    const { globPattern, ignoreCreateEvents, ignoreChangeEvents, ignoreDeleteEvents, onWatcher } = definition;
    const watcher = vscode.workspace.createFileSystemWatcher(
      globPattern,
      ignoreCreateEvents,
      ignoreChangeEvents,
      ignoreDeleteEvents
    );
    for (const event of WATCHER_EVENTS) {
      if (definition[event] !== undefined) {
        watcher[event](uri => definition[event]?.(uri, context), undefined, context.subscriptions);
      }
    }
    onWatcher?.(watcher, context);
    return watcher;
  },
  diagnosticCollection({ vscode, definition: { name, onCollection }, context }) {
    const collection = vscode.languages.createDiagnosticCollection(name);
    onCollection(collection, context);
    return collection;
  },
  telemetryLogger({ vscode, definition: { createSender, options, onLogger }, context }) {
    const logger = vscode.env.createTelemetryLogger(createSender(context), options);
    onLogger(logger, context);
    return logger;
  },
  rendererMessaging({ vscode, definition: { rendererId, onDidReceiveMessage, onMessaging }, context }) {
    const messaging = vscode.notebooks.createRendererMessaging(rendererId);
    const subscription =
      onDidReceiveMessage && messaging.onDidReceiveMessage(event => onDidReceiveMessage(event, messaging, context));
    onMessaging?.(messaging, context);
    // The messaging itself has nothing to dispose, only the listener on it
    return { dispose: () => subscription?.dispose() };
  }
};
