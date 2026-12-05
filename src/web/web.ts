// `vscode-svelte/web`: what VS Code can do under the web's own APIs (standards first, then `chrome.*`), and everything
// else as VS Code's own `vscode`
import * as vscode from "vscode";
import type { ExtensionContext } from "vscode";

import { createWebOn } from "./create.ts";
import type { WebOptions } from "./create.ts";
import { vscodeHost } from "./vscode-host.ts";

export { DownloadLocation } from "./chrome/downloads/downloads.ts";
export { DownloadState, FilenameConflictAction, InterruptReason } from "./chrome/downloads/types.ts";
export type { DownloadDelta, DownloadItem, DownloadOptions, DownloadQuery } from "./chrome/downloads/types.ts";
export type { Alarm, AlarmCreateInfo } from "./chrome/alarms/types.ts";
export type { NotificationOptions } from "./chrome/notifications/notifications.ts";
export { OnInstalledReason } from "./chrome/runtime/types.ts";
export type { InstalledDetails, MessageSender } from "./chrome/runtime/types.ts";
export { StorageAreaName } from "./chrome/storage/types.ts";
export type { StorageChange, StorageChanges } from "./chrome/storage/types.ts";
export type { WebOptions } from "./create.ts";
export { DeviceFeature } from "./device-page/features.ts";
export type { DevicePageOptions } from "./device-page/device-page.ts";
export type { WebAllowance } from "./page/bridge.ts";
export { UserIdleState } from "./standard/idle-detector.ts";

/**
 * The web APIs for an entrypoint. Call it in `activate`: listeners go with `context.subscriptions`, while alarms,
 * downloads and session storage live on, and tell the next generation's listeners.
 * @example
 * const { chrome, navigator } = createWeb({ context });
 * chrome.alarms.onAlarm.addListener(({ name }) => void navigator.clipboard.writeText(name));
 */
export function createWeb({ context, ...options }: { context: ExtensionContext } & WebOptions) {
  return {
    ...createWebOn({
      host: vscodeHost(context.extensionUri),
      context,
      options
    }),
    /** What has no web counterpart, as it is. */
    vscode,
    context
  };
}
