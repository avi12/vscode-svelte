// The entrypoints that listen or report: events, file system watchers, diagnostics, telemetry and notebook renderer
// messages. What each makes, and every listener on it, is disposed with its context
import type {
  DiagnosticCollection,
  env,
  Event,
  ExtensionContext,
  FileSystemWatcher,
  GlobPattern,
  NotebookEditor,
  NotebookRendererMessaging,
  TelemetryLogger,
  TelemetryLoggerOptions,
  Uri
} from "vscode";

import { EntrypointKind } from "#entrypoint/kinds.ts";

/** One listener on one event, such as `workspace.onDidSaveTextDocument`. */
export interface EventListenerRegistration<Value> {
  /** The event to listen to, asked for on activation. */
  getEvent(context: ExtensionContext): Event<Value>;
  listener(value: Value, context: ExtensionContext): unknown;
}

/** The arguments of `workspace.createFileSystemWatcher`, and the listeners on the watcher. */
export interface FileSystemWatcherRegistration {
  globPattern: GlobPattern;
  ignoreCreateEvents?: boolean;
  ignoreChangeEvents?: boolean;
  ignoreDeleteEvents?: boolean;
  onDidCreate?(uri: Uri, context: ExtensionContext): unknown;
  onDidChange?(uri: Uri, context: ExtensionContext): unknown;
  onDidDelete?(uri: Uri, context: ExtensionContext): unknown;
  /** Gets the watcher itself. */
  onWatcher?(watcher: FileSystemWatcher, context: ExtensionContext): void;
}

/** The arguments of `languages.createDiagnosticCollection`. */
export interface DiagnosticCollectionRegistration {
  name?: string;
  /** Gets the collection, to set diagnostics in it. */
  onCollection(collection: DiagnosticCollection, context: ExtensionContext): void;
}

/** The arguments of `env.createTelemetryLogger`. */
export interface TelemetryLoggerRegistration {
  createSender(context: ExtensionContext): Parameters<typeof env.createTelemetryLogger>[0];
  options?: TelemetryLoggerOptions;
  /** Gets the logger, to log usage and errors with it. */
  onLogger(logger: TelemetryLogger, context: ExtensionContext): void;
}

/** The arguments of `notebooks.createRendererMessaging`. */
export interface RendererMessagingRegistration {
  /** The renderer's `id` in `contributes.notebookRenderer`. */
  rendererId: string;
  /** A message the renderer posted, from `editor`. */
  onDidReceiveMessage?(
    event: { readonly editor: NotebookEditor; readonly message: unknown },
    messaging: NotebookRendererMessaging,
    context: ExtensionContext
  ): unknown;
  /** Gets the messaging, to post to the renderer. */
  onMessaging?(messaging: NotebookRendererMessaging, context: ExtensionContext): void;
}

/** An entrypoint that listens to one event. */
export function defineEventListener<Value>(registration: EventListenerRegistration<Value>) {
  return {
    ...registration,
    kind: EntrypointKind.EVENT_LISTENER
  } as const;
}

/** An entrypoint that watches the files matching one glob pattern. */
export function defineFileSystemWatcher(registration: FileSystemWatcherRegistration) {
  return {
    ...registration,
    kind: EntrypointKind.FILE_SYSTEM_WATCHER
  } as const;
}

/** An entrypoint that owns one collection of diagnostics, cleared when it is swapped out. */
export function defineDiagnosticCollection(registration: DiagnosticCollectionRegistration) {
  return {
    ...registration,
    kind: EntrypointKind.DIAGNOSTIC_COLLECTION
  } as const;
}

/** An entrypoint that creates one telemetry logger, which honors the user's telemetry settings. */
export function defineTelemetryLogger(registration: TelemetryLoggerRegistration) {
  return {
    ...registration,
    kind: EntrypointKind.TELEMETRY_LOGGER
  } as const;
}

/** An entrypoint that exchanges messages with one notebook renderer. */
export function defineRendererMessaging(registration: RendererMessagingRegistration) {
  return {
    ...registration,
    kind: EntrypointKind.RENDERER_MESSAGING
  } as const;
}

/** What a function of this module makes. */
export type ListenerEntrypoint = ReturnType<
  | typeof defineEventListener<unknown>
  | typeof defineFileSystemWatcher
  | typeof defineDiagnosticCollection
  | typeof defineTelemetryLogger
  | typeof defineRendererMessaging
>;
