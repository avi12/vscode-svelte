// The web's `IdleDetector` over the window's activity: VS Code knows neither the system's idle time nor a locked screen,
// so `userState` follows the window and `screenState` stays `null`
import type { Disposal } from "#web/core/event.ts";
import type { EditorHost, HostWindowState } from "#web/core/host.ts";

const GRANTED = "granted";
const CHANGE_EVENT = "change";

export const UserIdleState = {
  ACTIVE: "active",
  IDLE: "idle"
} as const;

/** One of `UserIdleState`'s values. */
export type UserIdleState = (typeof UserIdleState)[keyof typeof UserIdleState];

/** The web's `IdleOptions`. */
interface IdleDetectorOptions {
  threshold?: number;
  signal?: AbortSignal;
}

function stateOf({ active }: HostWindowState) {
  return active ? UserIdleState.ACTIVE : UserIdleState.IDLE;
}

/** The `IdleDetector` class of one generation. */
export function createIdleDetectorClass({
  disposal,
  host
}: {
  disposal: Disposal;
  host: Pick<EditorHost, "windowState" | "onDidChangeWindowState">;
}) {
  return class IdleDetector extends EventTarget {
    static async requestPermission() {
      return GRANTED;
    }

    userState: UserIdleState | null = null;
    readonly screenState = null;
    onchange: ((event: Event) => void) | null = null;
    #isStarted = false;

    /** VS Code decides how long without input counts as idle, so `threshold` is not used. */
    async start({ signal }: IdleDetectorOptions = {}) {
      signal?.throwIfAborted();

      if (this.#isStarted) {
        throw new DOMException("The detector is already started.", "InvalidStateError");
      }

      this.#isStarted = true;
      this.userState = stateOf(host.windowState());
      const subscription = host.onDidChangeWindowState(next => {
        const state = stateOf(next);
        if (state !== this.userState) {
          this.userState = state;
          const event = new Event(CHANGE_EVENT);
          this.onchange?.(event);
          this.dispatchEvent(event);
        }
      });
      const stop = () => {
        disposal.delete(stop);
        subscription.dispose();
        this.#isStarted = false;
      };

      disposal.add(stop);
      signal?.addEventListener("abort", stop, { once: true });
    }
  };
}
