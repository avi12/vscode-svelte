// `navigator.clipboard.readText` and `writeText` over `env.clipboard`, where the webview blocks the real one
import { isString } from "#web/parity/guards.ts";
import { defineOn } from "#web/parity/install.ts";
import { ParityMember } from "#web/parity/port.ts";
import type { ParityPort } from "#web/parity/port.ts";

/** What the web answers when focus or permission is missing, which is all a webview's clipboard says. */
const BLOCKED = new Set(["NotAllowedError", "SecurityError"]);

/** The part of `Clipboard` the host can serve. */
interface TextClipboard {
  readText(): Promise<string>;
  writeText(text: string): Promise<void>;
}

/** How the polyfill relates to the page's own clipboard. */
export const ClipboardMode = {
  /** The page's own clipboard first, the host's when it is missing or blocked. */
  FALLBACK: "fallback",
  /** Always the host's. */
  ALWAYS: "always"
} as const;

/** One of `ClipboardMode`'s values. */
export type ClipboardMode = (typeof ClipboardMode)[keyof typeof ClipboardMode];

function isBlocked(error: unknown) {
  return error instanceof Error && BLOCKED.has(error.name);
}

/**
 * The text methods of the clipboard. Differences from the web: no focus or permission, and `read` and `write` of
 * blobs stay the page's own (or reject `NotSupportedError` when it has none).
 */
export function createClipboard({
  port,
  native,
  mode = ClipboardMode.FALLBACK
}: {
  port: ParityPort;
  native: Partial<Clipboard> | undefined;
  mode?: ClipboardMode | undefined;
}) {
  const viaHost: TextClipboard = {
    async readText() {
      const text = await port.call(ParityMember.CLIPBOARD_READ, []);
      if (!isString(text)) {
        throw new TypeError("The host answered the clipboard with something else");
      }

      return text;
    },
    async writeText(text) {
      await port.call(ParityMember.CLIPBOARD_WRITE, [String(text)]);
    }
  };

  async function attempt<Result>({
    run,
    fallback
  }: {
    run: (() => Promise<Result>) | undefined;
    fallback: () => Promise<Result>;
  }) {
    const shouldAskHost = run === undefined || mode === ClipboardMode.ALWAYS;
    if (shouldAskHost) {
      return fallback();
    }

    try {
      return await run();
    } catch (error) {
      if (!isBlocked(error)) {
        throw error;
      }

      return fallback();
    }
  }

  function unsupported(): never {
    throw new DOMException("Only text is supported", "NotSupportedError");
  }

  return Object.assign(new EventTarget(), {
    readText: async () =>
      attempt({
        run: native?.readText?.bind(native),
        fallback: viaHost.readText
      }),
    writeText: async (text: string) =>
      attempt({
        run: native?.writeText?.bind(native, text),
        fallback: async () => viaHost.writeText(text)
      }),
    read: async () => native?.read?.() ?? unsupported(),
    write: async (items: ClipboardItems) => native?.write?.(items) ?? unsupported()
  });
}

/** Installs the clipboard on `navigator`. */
export function installClipboard({
  navigator,
  port,
  mode
}: {
  navigator: { clipboard?: Partial<Clipboard> };
  port: ParityPort;
  mode?: ClipboardMode | undefined;
}) {
  return defineOn({
    target: navigator,
    key: "clipboard",
    value: createClipboard({
      port,
      native: navigator.clipboard,
      mode
    })
  });
}
