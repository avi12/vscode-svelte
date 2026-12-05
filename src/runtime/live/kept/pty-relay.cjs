// @ts-check
// A pseudoterminal's terminal stays open across generations, so VS Code gets a pseudoterminal that passes everything to
// the newest one.
"use strict";

/** @typedef {import("vscode").Pseudoterminal} Pty */
/** @typedef {import("vscode").TerminalDimensions} Dimensions */
/** @typedef {import("vscode").EventEmitter<any>} Emitter */

const EVENTS = /** @type {const} */ (["onDidWrite", "onDidOverrideDimensions", "onDidClose", "onDidChangeName"]);

/**
 * @param {object} parts
 * @param {Pty} parts.pty  The first generation's
 * @param {new () => Emitter} parts.emitterClass  VS Code's event emitter class
 */
function createPtyRelay({ pty, emitterClass }) {
  let current = pty;
  /** The size VS Code opened the terminal with, or last set; `null` before it opens. @type {Dimensions | null | undefined} */
  let dimensions = null;
  const emitters = Object.fromEntries(EVENTS.map(event => [event, new emitterClass()]));
  /** @type {{ dispose(): unknown }[]} */
  let subscriptions = [];

  function listen() {
    subscriptions = EVENTS.flatMap(event => {
      const subscription = current[event]?.((/** @type {any} */ value) => emitters[event]?.fire(value));
      return subscription ? [subscription] : [];
    });
  }
  listen();

  /** @type {Pty} */
  const relay = {
    ...Object.fromEntries(EVENTS.map(event => [event, emitters[event]?.event])),
    onDidWrite: /** @type {Emitter} */ (emitters["onDidWrite"]).event,
    open(initial) {
      dimensions = initial;
      current.open(initial);
    },
    close: () => current.close(),
    handleInput: data => current.handleInput?.(data),
    setDimensions(next) {
      dimensions = next;
      current.setDimensions?.(next);
    }
  };

  return {
    pty: relay,
    /**
     * Closes the pseudoterminal in use, so it lets go of what it started, and opens the next one in the same terminal.
     * @param {Pty} next
     */
    swap(next) {
      if (next === current) {
        return;
      }

      for (const subscription of subscriptions.splice(0)) {
        subscription.dispose();
      }

      const isOpen = dimensions !== null;
      if (isOpen) {
        current.close();
      }

      current = next;
      listen();

      if (isOpen) {
        current.open(dimensions ?? undefined);
      }
    }
  };
}

module.exports = { createPtyRelay };
