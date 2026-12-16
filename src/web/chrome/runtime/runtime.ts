// `chrome.runtime` over the extension's context and manifest
import * as z from "zod";

import { onRealStop } from "#runtime/shared/suspension.ts";
import { publish } from "#web/core/channel.ts";
import { channelEvent, ChromeEvent } from "#web/core/event.ts";
import type { Disposal } from "#web/core/event.ts";
import type { EditorHost, HostContext } from "#web/core/host.ts";
import type { KeptState } from "#web/core/kept.ts";
import { archName, platformName } from "#web/core/platform.ts";

import { createMessaging } from "./messaging.ts";
import { OnInstalledReason } from "./types.ts";
import { createUninstallUrl } from "./uninstall-url.ts";

/** Where the version that last ran is remembered. */
const VERSION_KEY = "chrome.runtime.version";

/** Chrome's names of Node's platforms and architectures. */
const PLATFORM_OS: Partial<Record<NodeJS.Platform, string>> = {
  win32: "win",
  darwin: "mac",
  linux: "linux",
  openbsd: "openbsd"
};
const PLATFORM_ARCH: Partial<Record<NodeJS.Architecture, string>> = {
  arm: "arm",
  arm64: "arm64",
  ia32: "x86-32",
  x64: "x86-64"
};

const versioned = z.looseObject({ version: z.string() });

function checkInstall({ context, state }: { context: HostContext; state: KeptState }) {
  if (state.hasCheckedInstall) {
    return;
  }

  state.hasCheckedInstall = true;
  publish({
    channel: state.startup,
    args: []
  });
  const version = versioned.safeParse(context.extension.packageJSON).data?.version;
  const previous = context.globalState.get(VERSION_KEY);
  if (version === undefined || previous === version) {
    return;
  }

  void context.globalState.update(VERSION_KEY, version);
  publish({
    channel: state.installed,
    args: [
      typeof previous === "string"
        ? {
            reason: OnInstalledReason.UPDATE,
            previousVersion: previous
          }
        : { reason: OnInstalledReason.INSTALL }
    ]
  });
}

/** `chrome.runtime` for one generation. */
export function createRuntime({
  disposal,
  context,
  host,
  state
}: {
  disposal: Disposal;
  context: HostContext;
  host: Pick<EditorHost, "executeCommand" | "joinExtensionUri" | "files">;
  state: KeptState;
}) {
  const { id, packageJSON } = context.extension;
  checkInstall({
    context,
    state
  });
  // Its own disposal, so its listeners are still there when a generation ends: a hot swap does not suspend
  const onSuspend = new ChromeEvent<[]>({ disposal: new Set() });
  const forget = onRealStop(async () => onSuspend.dispatchAndWait());
  disposal.add(forget);

  return {
    id,
    /** VS Code's `package.json`, not a Chrome manifest. */
    getManifest: () => structuredClone(packageJSON),
    getVersion: () => versioned.parse(packageJSON).version,
    /** The `file:` (or remote) URI of a file of the extension; a webview needs `asWebviewUri` of it. */
    getURL: (path: string) => host.joinExtensionUri(path),
    async getPlatformInfo() {
      const platform = platformName();
      const arch = archName();
      return {
        os: platform && PLATFORM_OS[platform],
        arch: arch && PLATFORM_ARCH[arch]
      };
    },
    /** The extension's settings, which is where VS Code keeps options. */
    async openOptionsPage() {
      await host.executeCommand({
        command: "workbench.action.openSettings",
        args: [`@ext:${id}`]
      });
    },
    setUninstallURL: createUninstallUrl({
      host,
      context
    }),
    onInstalled: channelEvent({
      disposal,
      channel: state.installed
    }),
    onStartup: channelEvent({
      disposal,
      channel: state.startup
    }),
    onSuspend,
    ...createMessaging({
      disposal,
      receivers: state.receivers,
      id
    })
  };
}
