// @ts-check
// A pseudoterminal's terminal stays open across generations, so VS Code gets a pseudoterminal that passes everything to
// the newest one. Pseudoterminals that agree on a handoff pass what they run to the next instead of ending it.
"use strict";

/** @typedef {import("vscode").Pseudoterminal} Pty */
/** @typedef {import("vscode").TerminalDimensions} Dimensions */
/** @typedef {import("vscode").EventEmitter<any>} Emitter */
/** @typedef {import("#entrypoint/ui-registrations.ts").HandoffPseudoterminal} HandoffPty */

const EVENTS = /** @type {const} */ (["onDidWrite", "onDidOverrideDimensions", "onDidClose", "onDidChangeName"]);

/**
 * @param {Pty} pty
 * @returns {pty is HandoffPty}
 */
function canHandOff(pty) {
  const { handoffVersion, handoff, adopt } = /** @type {Partial<HandoffPty>} */ (pty);
  const hasVersion = typeof handoffVersion === "number";
  const hasHandoff = typeof handoff === "function";
  const hasAdopt = typeof adopt === "function";
  return hasVersion && hasHandoff && hasAdopt;
}

/**
 * Moves what the previous pseudoterminal runs to the next one.
 * @param {object} parts
 * @param {Pty} parts.previous
 * @param {Pty} parts.next
 * @param {Dimensions | undefined} parts.dimensions
 * @returns {boolean} `false` when the previous one still has to be closed and the next one opened
 */
function handOff({ previous, next, dimensions }) {
  const canBothHandOff = canHandOff(previous) && canHandOff(next);
  if (!canBothHandOff) {
    return false;
  }

  const isSameVersion = previous.handoffVersion === next.handoffVersion;
  if (!isSameVersion) {
    return false;
  }

  /** @type {unknown} */
  let state;
  try {
    state = previous.handoff();
  } catch (error) {
    console.error("A pseudoterminal's handoff failed", error);
    return false;
  }

  try {
    next.adopt(state, dimensions);
    return true;
  } catch (error) {
    console.error("A pseudoterminal's adopt failed", error);
  }

  // The previous one takes its state back, so that closing it ends what it started
  try {
    previous.adopt(state, dimensions);
  } catch (error) {
    console.error("A pseudoterminal could not take its state back", error);
  }
  return false;
}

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
     * Puts the next pseudoterminal in the same terminal: it adopts what the one in use hands off, or else the one in use
     * is closed, so it lets go of what it started, and the next one is opened.
     * @param {Pty} next
     */
    swap(next) {
      if (next === current) {
        return;
      }

      for (const subscription of subscriptions.splice(0)) {
        subscription.dispose();
      }

      const previous = current;
      current = next;
      // Before the handoff, so that nothing the next one writes while adopting is lost
      listen();

      if (dimensions === null) {
        return;
      }

      const isHandedOff = handOff({
        previous,
        next,
        dimensions
      });
      if (!isHandedOff) {
        previous.close();
        next.open(dimensions);
      }
    }
  };
}

module.exports = { createPtyRelay };
