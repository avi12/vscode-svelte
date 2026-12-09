// What outlives a session: the output channel, the store behind what the running entrypoints hold, and the data of what
// the next session takes over. What these call of a session, they call through `ports`, which each session points at its
// own code

import type * as vscodeTypes from "vscode";
import type { ExtensionContext } from "vscode";

import { createLiveApi } from "#runtime/live-api.ts";
import { createL10n } from "#runtime/live/l10n.ts";
import type { createNativeRunner } from "#runtime/native/native-runner.ts";
import type { LoaderOptions } from "#runtime/native/options.ts";
import { createGenerationClock } from "#runtime/relay/generation-clock.ts";
import type { createRelay } from "#runtime/relay/relay.ts";
import { CORE_VERSION } from "#runtime/swap/handover.ts";
import { createStore } from "#runtime/swap/kernel.ts";

import type { GenerationsState } from "./generations.ts";
import { createIconVersions } from "./icon-versions.ts";
import type { Log } from "./log.ts";
import { createSwapperState } from "./state/states.ts";
import type { SwapperState } from "./swapper.ts";

export const OUTPUT_CHANNEL_NAME = "vscode-svelte";

/** What the units that outlive a session call of the running one */
interface Ports {
  /** Writes to the output channel */
  log: Log;
  /** Takes the edited modules in */
  recordEdits: (ids: string[]) => Promise<unknown>;
  /** Moves the entrypoints to a new runner */
  reconfigure: () => void;
  /** The entrypoint the running code serves */
  ownerOf: () => string | undefined;
}
type Host = Awaited<ReturnType<typeof createNativeRunner>>;
/**
 *
 */
export type Core = ReturnType<typeof createCore>;

/**
 *
 */
export function createCore(vscode: typeof vscodeTypes) {
  const output = vscode.window.createOutputChannel(OUTPUT_CHANNEL_NAME);

  const ports: Ports = {
    log() {},
    recordEdits: () => Promise.resolve(),
    reconfigure() {},
    ownerOf: () => undefined
  };
  return {
    version: CORE_VERSION,
    /** Stops all that was released, for a next session that cannot take it over. */
    discard: undefined as (() => Promise<void>) | undefined,
    store: createStore(),
    output,
    ports,
    relay: undefined as ReturnType<typeof createRelay> | undefined,
    host: undefined as Host | undefined,
    generations: {
      running: new Map(),
      reported: new Set()
    } as GenerationsState,
    swapper: createSwapperState() as SwapperState,
    /** The signal obeyed last, so none written while the sessions change is missed. */
    seenSignal: undefined as string | undefined
  };
}

/**
 * The running session's code over the core's store: what the entrypoints hold keeps its identity and runs this code.
 */
export function bindCore({
  core: { store, ports },
  vscode,
  context,
  options
}: {
  core: Core;
  vscode: typeof vscodeTypes;
  context: ExtensionContext;
  options: LoaderOptions;
}) {
  const l10n = createL10n({
    vscode,
    root: options.root,
    log: message => ports.log(message),
    store
  });
  const live = createLiveApi({
    hasPageClient: true,
    vscode,
    l10n: l10n?.api,
    swapMessage: options.swapMessage,
    ownerOf: () => ports.ownerOf(),
    note: message => ports.log(message),
    panelState: context.workspaceState,
    manifest: () => context.extension?.packageJSON,
    ownId: () => context.extension?.id,
    store,
    ...(vscode.Uri && {
      treeItem: createIconVersions({
        uris: vscode.Uri
      })
    })
  });
  return {
    l10n,
    live,
    clock: createGenerationClock(store)
  };
}
