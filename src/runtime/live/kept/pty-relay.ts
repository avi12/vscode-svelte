// A pseudoterminal's terminal stays open across generations, so VS Code gets a pseudoterminal that passes everything to
// the newest one. Pseudoterminals that agree on a handoff pass what they run to the next instead of ending it.

import type { Pseudoterminal, TerminalDimensions, EventEmitter } from "vscode";

import type { HandoffPseudoterminal } from "#entrypoint/registrations/ui.ts";
import type { Store } from "#runtime/swap/kernel.ts";

type Pty = Pseudoterminal;
type Dimensions = TerminalDimensions;
type Emitter = EventEmitter<any>;
type HandoffPty = HandoffPseudoterminal;
/**
 *
 */
export type Lasting = (task: () => unknown) => unknown;

const EVENTS = ["onDidWrite", "onDidOverrideDimensions", "onDidClose", "onDidChangeName"] as const;

function canHandOff(pty: Pty): pty is HandoffPty {
  const { handoffVersion, handoff, adopt } = pty as Partial<HandoffPty>;
  const hasVersion = typeof handoffVersion === "number";
  const hasHandoff = typeof handoff === "function";
  const hasAdopt = typeof adopt === "function";
  return hasVersion && hasHandoff && hasAdopt;
}

/**
 * Moves what the previous pseudoterminal runs to the next one.
 * @returns `false` when the previous one still has to be closed and the next one opened
 */
function handOff({ previous, next, dimensions }: { previous: Pty; next: Pty; dimensions: Dimensions | undefined }) {
  const canBothHandOff = canHandOff(previous) && canHandOff(next);
  if (!canBothHandOff) {
    return false;
  }

  const isSameVersion = previous.handoffVersion === next.handoffVersion;
  if (!isSameVersion) {
    return false;
  }

  let state: unknown;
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

/** What one relay holds. */
export interface Relay {
  /** The newest generation's */
  current: Pty;
  /**
   * The size VS Code opened the terminal with, or last set; `null`
   * before it opens
   */
  dimensions: Dimensions | null | undefined;
  /** What VS Code listens to, by event */
  emitters: Record<string, Emitter>;
  /** To the newest one's events */
  subscriptions: { dispose(): unknown }[];
}

/**
 *
 */
export function createPtyRelays({
  emitterClass,
  store,
  lasting
}: {
  /** VS Code's event emitter class */
  emitterClass: new () => Emitter;
  store: Store;
  /** What a pseudoterminal's methods start is the terminal's, not their generation's */
  lasting: Lasting;
}) {
  const fire = store.delegating({
    name: "pty.fire",
    implementation: (emitter: Emitter, value) => emitter.fire(value)
  });
  const standIns = store.facading({
    name: "pty",
    call: {
      open(relay: Relay, initial) {
        relay.dimensions = initial;
        lasting(() => relay.current.open(initial));
      },
      close: (relay: Relay) => lasting(() => relay.current.close()),
      handleInput: (relay: Relay, data) => lasting(() => relay.current.handleInput?.(data)),
      setDimensions(relay: Relay, next) {
        relay.dimensions = next;
        lasting(() => relay.current.setDimensions?.(next));
      }
    }
  });

  function listen(relay: Relay) {
    relay.subscriptions = EVENTS.flatMap(event => {
      const emitter = relay.emitters[event] as Emitter;
      const subscription = relay.current[event]?.(fire(emitter));
      return subscription ? [subscription] : [];
    });
  }

  return {
    /** @param pty - The first generation's */
    create(pty: Pty) {
      const relay: Relay = {
        current: pty,
        dimensions: null,
        emitters: Object.fromEntries(EVENTS.map(event => [event, new emitterClass()])),
        subscriptions: []
      };
      listen(relay);
      const events = Object.fromEntries(EVENTS.map(event => [event, relay.emitters[event]?.event]));
      return {
        relay,
        pty: Object.assign(standIns(relay), events) as Pty
      };
    },
    /**
     * Puts the next pseudoterminal in the same terminal: it adopts what the one in use hands off, or else the one in use
     * is closed, so it lets go of what it started, and the next one is opened.
     */
    swap({ relay, next }: { relay: Relay; next: Pty }) {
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
