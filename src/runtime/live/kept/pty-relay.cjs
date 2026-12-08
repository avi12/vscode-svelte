// @ts-check
// A pseudoterminal's terminal stays open across generations, so VS Code gets a pseudoterminal that passes everything to
// the newest one. Pseudoterminals that agree on a handoff pass what they run to the next instead of ending it.
"use strict";

/** @typedef {import("vscode").Pseudoterminal} Pty */
/** @typedef {import("vscode").TerminalDimensions} Dimensions */
/** @typedef {import("vscode").EventEmitter<any>} Emitter */
/** @typedef {import("#entrypoint/ui-registrations.ts").HandoffPseudoterminal} HandoffPty */
/** @typedef {(task: () => unknown) => unknown} Lasting */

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
 * What one relay holds.
 * @typedef {object} Relay
 * @property {Pty} current  The newest generation's
 * @property {Dimensions | null | undefined} dimensions  The size VS Code opened the terminal with, or last set; `null`
 *   before it opens
 * @property {Record<string, Emitter>} emitters  What VS Code listens to, by event
 * @property {{ dispose(): unknown }[]} subscriptions  To the newest one's events
 */

/**
 * @param {object} parts
 * @param {new () => Emitter} parts.emitterClass  VS Code's event emitter class
 * @param {import("../../swap/kernel.cjs").Store} parts.store
 * @param {Lasting} parts.lasting  What a pseudoterminal's methods start is the terminal's, not their generation's
 */
function createPtyRelays({ emitterClass, store, lasting }) {
  const fire = store.delegating({
    name: "pty.fire",
    implementation: (/** @type {Emitter} */ emitter, value) => emitter.fire(value)
  });
  const standIns = store.facading({
    name: "pty",
    call: {
      open(/** @type {Relay} */ relay, initial) {
        relay.dimensions = initial;
        lasting(() => relay.current.open(initial));
      },
      close: (/** @type {Relay} */ relay) => lasting(() => relay.current.close()),
      handleInput: (/** @type {Relay} */ relay, data) => lasting(() => relay.current.handleInput?.(data)),
      setDimensions(/** @type {Relay} */ relay, next) {
        relay.dimensions = next;
        lasting(() => relay.current.setDimensions?.(next));
      }
    }
  });

  /** @param {Relay} relay */
  function listen(relay) {
    relay.subscriptions = EVENTS.flatMap(event => {
      const emitter = /** @type {Emitter} */ (relay.emitters[event]);
      const subscription = relay.current[event]?.(fire(emitter));
      return subscription ? [subscription] : [];
    });
  }

  return {
    /** @param {Pty} pty  The first generation's */
    create(pty) {
      /** @type {Relay} */
      const relay = {
        current: pty,
        dimensions: null,
        emitters: Object.fromEntries(EVENTS.map(event => [event, new emitterClass()])),
        subscriptions: []
      };
      listen(relay);
      const events = Object.fromEntries(EVENTS.map(event => [event, relay.emitters[event]?.event]));
      return {
        relay,
        pty: /** @type {Pty} */ (Object.assign(standIns(relay), events))
      };
    },
    /**
     * Puts the next pseudoterminal in the same terminal: it adopts what the one in use hands off, or else the one in use
     * is closed, so it lets go of what it started, and the next one is opened.
     * @param {{ relay: Relay, next: Pty }} parts
     */
    swap({ relay, next }) {
      const previous = relay.current;
      if (next === previous) {
        return;
      }

      for (const subscription of relay.subscriptions.splice(0)) {
        subscription.dispose();
      }

      relay.current = next;
      // Before the handoff, so that nothing the next one writes while adopting is lost
      listen(relay);
      const { dimensions } = relay;
      if (dimensions === null) {
        return;
      }

      lasting(() => {
        const isHandedOff = handOff({
          previous,
          next,
          dimensions
        });
        if (!isHandedOff) {
          previous.close();
          next.open(dimensions);
        }
      });
    }
  };
}

module.exports = { createPtyRelays };
