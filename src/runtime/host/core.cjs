// @ts-check
// What outlives a session: the output channel, what the running entrypoints hold, and the data of what the next session
// takes over. What these call of a session, they call through `ports`, which each session points at its own code
"use strict";
const { createLiveApi } = require("../live-api.cjs");
const { createL10n } = require("../live/l10n.cjs");
const { createGenerationClock } = require("../relay/generation-clock.cjs");

const OUTPUT_CHANNEL_NAME = "vscode-svelte";

/**
 * @typedef {object} Ports What the units that outlive a session call of the running one
 * @property {import("./log.cjs").Log} log Writes to the output channel
 * @property {(ids: string[]) => Promise<unknown>} recordEdits Takes the edited modules in
 * @property {() => void} reconfigure Moves the entrypoints to a new runner
 * @property {() => string | undefined} ownerOf The entrypoint the running code serves
 */
/** @typedef {Awaited<ReturnType<typeof import("../native/native-runner.cjs").createNativeRunner>>} Host */
/** @typedef {ReturnType<typeof createCore>} Core */

/**
 * @param {object} parts
 * @param {typeof import("vscode")} parts.vscode
 * @param {import("vscode").ExtensionContext} parts.context
 * @param {import("../native/options.cjs").LoaderOptions} parts.options
 */
function createCore({ vscode, context, options }) {
  const output = vscode.window.createOutputChannel(OUTPUT_CHANNEL_NAME);
  /** @type {Ports} */
  const ports = {
    log() {},
    recordEdits: () => Promise.resolve(),
    reconfigure() {},
    ownerOf: () => undefined
  };
  const l10n = createL10n({
    vscode,
    root: options.root,
    log: message => ports.log(message)
  });
  const live = createLiveApi({
    vscode,
    l10n: l10n?.api,
    swapMessage: options.swapMessage,
    ownerOf: () => ports.ownerOf(),
    panelState: context.workspaceState
  });
  return {
    output,
    ports,
    l10n,
    live,
    clock: createGenerationClock(),
    /** @type {ReturnType<typeof import("../relay/relay.cjs").createRelay> | undefined} */
    relay: undefined,
    /** @type {Host | undefined} */
    host: undefined,
    /** @type {import("./generations.cjs").GenerationsState} */
    generations: {
      running: new Map(),
      reported: new Set()
    },
    /** @type {import("./swapper.cjs").SwapperState} */
    swapper: {
      editedIds: new Set(),
      failedNames: new Set(),
      failedIds: new Set(),
      isReconfigureNeeded: false
    },
    /** The signal obeyed last, so none written while the sessions change is missed. @type {string | undefined} */
    seenSignal: undefined
  };
}

module.exports = { createCore };
