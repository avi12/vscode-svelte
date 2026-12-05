// The web's `Notification` over a message toast. A toast has no click and cannot be closed by code, so there is no
// `onclick` and no `close()`; for buttons use `chrome.notifications`
import type { EditorHost } from "#web/core/host.ts";

const GRANTED = "granted";
const SHOW_EVENT = "show";
const CLOSE_EVENT = "close";
const ERROR_EVENT = "error";

/** The options of the web's `Notification` a toast can show. */
interface WebNotificationOptions {
  body?: string;
  tag?: string;
  data?: unknown;
}

/** The `Notification` class over the host's toasts. */
export function createNotificationClass({
  host,
  tags
}: {
  host: Pick<EditorHost, "showMessage">;
  /** The latest notification of each tag, which alone hears of its closing. */
  tags: Map<string, symbol>;
}) {
  return class Notification extends EventTarget {
    static readonly permission = GRANTED;

    static async requestPermission() {
      return GRANTED;
    }

    readonly title: string;
    readonly body: string;
    readonly tag: string;
    readonly data: unknown;
    onshow: ((event: Event) => void) | null = null;
    onclose: ((event: Event) => void) | null = null;
    onerror: ((event: Event) => void) | null = null;

    // Positional, as the web's is
    constructor(...[title, options = {}]: [title: string, options?: WebNotificationOptions]) {
      super();
      this.title = String(title);
      this.body = options.body ?? "";
      this.tag = options.tag ?? "";
      this.data = options.data ?? null;
      const token = Symbol(this.tag);
      if (this.tag !== "") {
        tags.set(this.tag, token);
      }

      // After the caller set its handlers
      queueMicrotask(async () => this.#show(token));
    }

    async #show(token: symbol) {
      try {
        const closed = host.showMessage({
          message: [this.title, this.body].filter(Boolean).join(" - "),
          buttons: []
        });
        this.#emit(SHOW_EVENT);
        await closed;

        const isLatest = this.tag === "" || tags.get(this.tag) === token;
        if (isLatest) {
          this.#emit(CLOSE_EVENT);
        }
      } catch {
        this.#emit(ERROR_EVENT);
      }
    }

    #emit(type: typeof SHOW_EVENT | typeof CLOSE_EVENT | typeof ERROR_EVENT) {
      const event = new Event(type);
      this[`on${type}`]?.(event);
      this.dispatchEvent(event);
    }
  };
}
