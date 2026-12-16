// One generation's web APIs over a given host; `web.ts` gives it VS Code
import * as z from "zod";

import { createDownloads, serveDevicePage } from "#node-features";

import { createAlarms } from "./chrome/alarms/alarms.ts";
import type { DownloadLocation } from "./chrome/downloads/types.ts";
import { createNotifications } from "./chrome/notifications/notifications.ts";
import { createRuntime } from "./chrome/runtime/runtime.ts";
import { createAction } from "./chrome/shell/action.ts";
import type { ActionOptions } from "./chrome/shell/action.ts";
import { createCommands } from "./chrome/shell/commands.ts";
import { createIdentity } from "./chrome/shell/identity.ts";
import type { IdentityOptions } from "./chrome/shell/identity.ts";
import { createManagement } from "./chrome/shell/management.ts";
import { createSidePanel } from "./chrome/shell/side-panel.ts";
import { createWindows } from "./chrome/shell/windows.ts";
import { createStorage } from "./chrome/storage/storage.ts";
import { createTabs } from "./chrome/tabs/tabs.ts";
import type { Disposal } from "./core/event.ts";
import type { EditorHost, HostContext } from "./core/host.ts";
import { keptState } from "./core/kept.ts";
import type { KeptState } from "./core/kept.ts";
import type { DevicePageOptions } from "./device-page/device-page.ts";
import { serveWebview } from "./page/bridge.ts";
import type { BridgedWebview, WebAllowance } from "./page/bridge.ts";
import { createStandard } from "./standard/standard.ts";

/** What `createWeb` can be configured with. */
export interface WebOptions {
  /** Where `chrome.downloads` writes a relative `filename`: the Downloads folder unless `workspace`. */
  downloads?: { location?: DownloadLocation };
  /** The status bar item of `chrome.action`; given, it shows at once, otherwise at the first call. */
  action?: ActionOptions;
  /** The contributed command ids `chrome.commands.onCommand` answers. */
  commands?: readonly string[];
  /** The webview view `chrome.sidePanel.open` shows. */
  sidePanel?: { viewId: string };
  identity?: IdentityOptions;
}

/** VS Code's `ExtensionMode.Development`. */
const DEVELOPMENT_MODE = 2;
const titled = z.looseObject({ displayName: z.string() });

interface Parts {
  disposal: Disposal;
  host: EditorHost;
  context: HostContext;
  options: WebOptions;
  state: KeptState;
}

function createExtensionApis({ disposal, host, context, options, state }: Parts) {
  const { id, packageJSON } = context.extension;
  return {
    // First, so that `onSuspend` runs while the other namespaces still listen
    runtime: createRuntime({
      disposal,
      context,
      host,
      state
    }),
    storage: createStorage({
      disposal,
      context,
      state
    }),
    downloads: createDownloads({
      disposal,
      state: state.downloads,
      host,
      location: options.downloads?.location
    }),
    alarms: createAlarms({
      disposal,
      state: state.alarms
    }),
    notifications: createNotifications({
      disposal,
      host,
      state: state.notifications
    }),
    tabs: createTabs({
      disposal,
      host,
      ids: state.tabIds
    }),
    windows: createWindows({
      disposal,
      host
    }),
    action: createAction({
      disposal,
      host,
      extensionId: id,
      defaultTitle: titled.safeParse(packageJSON).data?.displayName ?? id,
      options: options.action
    }),
    commands: createCommands({
      disposal,
      host,
      packageJSON,
      handled: options.commands ?? []
    }),
    sidePanel: createSidePanel({
      host,
      viewId: options.sidePanel?.viewId
    }),
    identity: createIdentity({
      host,
      options: options.identity
    }),
    management: createManagement({
      disposal,
      host,
      selfId: id,
      isDevelopment: context.extensionMode === DEVELOPMENT_MODE
    })
  };
}

/** The web APIs for one generation; their listeners end with `context.subscriptions`. */
export function createWebOn({
  host,
  context,
  options = {}
}: {
  host: EditorHost;
  context: HostContext;
  options?: WebOptions | undefined;
}) {
  const state = keptState(context.extension.id);
  const disposal: Disposal = new Set();
  context.subscriptions.push({
    dispose() {
      for (const dispose of disposal) {
        dispose();
      }
      disposal.clear();
    }
  });
  const {
    downloads: { downloadWithoutRedirects, ...downloads },
    ...namespaces
  } = createExtensionApis({
    disposal,
    host,
    context,
    options,
    state
  });
  const chrome = {
    ...namespaces,
    downloads
  };
  const standard = createStandard({
    disposal,
    host,
    context,
    state,
    setBadgeText: text => chrome.action.setBadgeText({ text })
  });

  return {
    chrome,
    ...standard,
    /**
     * A page of the extension in VS Code's integrated browser, where `navigator.mediaDevices`, `navigator.usb` and the
     * other device APIs work under VS Code's own permission prompts.
     */
    devicePage({ page, allow }: DevicePageOptions) {
      return serveDevicePage({
        disposal,
        host,
        servers: state.deviceServers,
        page,
        ...(allow && {
          allow
        })
      });
    },
    /** Lets the page of `webview` call what `allow` names, through `vscode-svelte/web/page`. */
    serveWebview({ webview, allow }: { webview: BridgedWebview; allow: WebAllowance }) {
      return serveWebview({
        disposal,
        webview,
        allow,
        host,
        storage: chrome.storage,
        downloads: {
          download: downloadWithoutRedirects,
          onChanged: downloads.onChanged
        },
        standard,
        saveTargets: state.saveTargets
      });
    }
  };
}
