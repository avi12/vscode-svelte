// `vscode-svelte/native`: VS Code's own surfaces for what a webview should not draw, made from plain data: quick picks
// with icons and buttons, input boxes that validate, notifications with actions, progress, status bar items,
// Markdown tooltips, trees and comment threads. They run in the extension host
export { createThreadView } from "./comment-thread.ts";
export type { ThreadComment, ThreadState, ThreadView, ThreadViewOptions } from "./comment-thread.ts";
export { askText } from "./input.ts";
export type { TextQuestion, Validation } from "./input.ts";
export { markdownTooltip } from "./markdown.ts";
export type { MarkdownTooltip } from "./markdown.ts";
export { notify } from "./notify.ts";
export type { Notification, NotificationAction } from "./notify.ts";
export { Place, runWithProgress } from "./progress.ts";
export type { ProgressReport, ProgressTask } from "./progress.ts";
export { pickValue, pickValues } from "./quick-pick.ts";
export type { PickButton, PickControls, PickItem, PickOptions, PickSeparator } from "./quick-pick.ts";
export { Severity } from "./severity.ts";
export { showStatus, Standing } from "./status-bar.ts";
export type { StatusView } from "./status-bar.ts";
export { createDataTree, NodeChildren } from "./tree.ts";
export type { DataTree, NodeView } from "./tree.ts";
