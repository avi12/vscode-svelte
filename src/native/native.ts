// `vscode-svelte/native`: VS Code's own surfaces for what a webview should not draw, made from plain data: quick picks
// with icons and buttons, input boxes that validate, notifications with actions, progress, status bar items,
// Markdown tooltips, trees and comment threads. They run in the extension host
export { createThreadView } from "./views/comment-thread.ts";
export type { ThreadComment, ThreadState, ThreadView, ThreadViewOptions } from "./views/comment-thread.ts";
export { askText } from "./dialogs/input.ts";
export type { TextQuestion, Validation } from "./dialogs/input.ts";
export { markdownTooltip } from "./common/markdown.ts";
export type { MarkdownTooltip } from "./common/markdown.ts";
export { notify } from "./dialogs/notify.ts";
export type { Notification, NotificationAction } from "./dialogs/notify.ts";
export { Place, runWithProgress } from "./dialogs/progress.ts";
export type { ProgressReport, ProgressTask } from "./dialogs/progress.ts";
export { pickValue, pickValues } from "./dialogs/quick-pick.ts";
export type { PickButton, PickControls, PickItem, PickOptions, PickSeparator } from "./dialogs/quick-pick.ts";
export { Severity } from "./common/severity.ts";
export { showStatus, Standing } from "./views/status-bar.ts";
export type { StatusView } from "./views/status-bar.ts";
export { createDataTree, NodeChildren } from "./views/tree.ts";
export type { DataTree, NodeView } from "./views/tree.ts";
export { operations, runDetached } from "./operations/detached.ts";
export { holdResource } from "./operations/resource.ts";
export { Continuity, DEFAULT_MAX_OPERATION_MINUTES, Reuse } from "#shared/native/operations/types.ts";
export type {
  DetachedContext,
  DetachedHandle,
  DetachedParts,
  HeldResource,
  OperationPort,
  OperationView,
  ResourceSpec
} from "#shared/native/operations/types.ts";
export {
  createTerminal,
  findTerminal,
  isTerminalAvailable,
  selectionReference,
  selectionText,
  TerminalPlace,
  TerminalUnavailableError
} from "./terminal/terminal.ts";
export type { SendOptions, TerminalHandle, TerminalSpec } from "./terminal/terminal.ts";
export { defaultReferenceFormat } from "./terminal/reference.ts";
export type { ReferenceFormat, SelectionSpan } from "./terminal/reference.ts";
