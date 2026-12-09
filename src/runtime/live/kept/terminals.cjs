// @ts-check
// Terminals outlive their generation, with each pseudoterminal behind a relay that moves to the next one's.
"use strict";
const { terminalKey } = require("./keys.cjs");
const { createKeptResources, required } = require("./resources.cjs");

/** @typedef {import("./resources.cjs").Resource} Resource */

/**
 * @param {object} parts
 * @param {import("./index.cjs").KeptWindow} parts.window
 * @param {ReturnType<typeof import("./pty-relay.cjs").createPtyRelays>} parts.ptys
 * @param {WeakMap<Resource, import("./pty-relay.cjs").Relay>} parts.relays  The pseudoterminal each terminal runs
 * @param {() => string | undefined} parts.scopeOf
 * @param {import("../../swap/kernel.cjs").Store} parts.store
 * @param {Set<any>} parts.entries
 */
function createTerminals({ window, ptys, relays, scopeOf, store, entries }) {
  /** Never disposed for the extension: the user may be using them. */
  const resources = createKeptResources({
    scopeOf,
    isGone: (/** @type {Resource} */ terminal) => terminal.exitStatus !== undefined,
    store,
    entries
  });

  /**
   * `window.createTerminal`, with a pseudoterminal behind a relay.
   * @param {any[]} args
   */
  function create(args) {
    const pty = /** @type {import("vscode").Pseudoterminal | undefined} */ (args[0]?.pty);
    return resources.claim({
      key: terminalKey(args),
      create() {
        if (!pty) {
          return required({
            namespace: window,
            name: "createTerminal"
          })(...args);
        }

        const relayed = ptys.create(pty);
        const terminal = required({
          namespace: window,
          name: "createTerminal"
        })({
          ...args[0],
          pty: relayed.pty
        });
        relays.set(terminal, relayed.relay);
        return terminal;
      },
      adopt(terminal) {
        const relay = relays.get(terminal);
        const isRelayed = pty && relay;
        if (isRelayed) {
          ptys.swap({
            relay,
            next: pty
          });
        }
      }
    });
  }

  return {
    create,
    resources
  };
}

module.exports = { createTerminals };
