// The host's end of `vscode-svelte/window`, one for each page `showPage` shows
import { CancellationTokenSource, window } from "vscode";
import type { CancellationToken, Progress, Webview } from "vscode";
import * as zod from "zod/mini";

import { createGuard } from "#lib/zod-guard.ts";
import { PAGE_RELOAD_MARKER, PAGE_RELOAD_MESSAGE } from "#shared/protocol.ts";
import { HOST_KIND, isAddressedEnvelope, isPageEnvelope, isWindowEnvelope } from "#webview/window/protocol.ts";
import { PAGE_KIND, WINDOW_MESSAGE, WINDOW_METHOD } from "#webview/window/protocol.ts";
import type { WindowCall, WindowHostMessage, WindowPageMessage } from "#webview/window/protocol.ts";

import { refusalOf } from "./allowance.ts";
import type { WindowAllowance } from "./allowance.ts";
import { perform } from "./perform.ts";
import { plainText, withoutUndefined } from "./values.ts";

/** Why a call the host can no longer answer fails in the page. */
const INTERRUPTED = "The extension host stopped answering this call";

/** A progress report as VS Code takes it. */
interface ProgressValue {
  message?: string;
  increment?: number;
}

/** A call that still runs. */
interface Running {
  cancellation: CancellationTokenSource;
  /** Set while a progress shows. */
  progress?: Progress<ProgressValue>;
  /** Ends a shown progress. */
  end?: () => void;
}

/** Where a message is addressed. */
interface Address {
  session: string;
  id: number;
}

type ProgressOptions = Extract<WindowCall, { method: typeof WINDOW_METHOD.WITH_PROGRESS }>["args"]["options"];

const isReloadRequest = createGuard(zod.object({ [PAGE_RELOAD_MESSAGE]: zod.literal(true) }));

/** Loads the page again: VS Code only reloads a webview whose HTML differs from what it shows. */
function reloadPage(webview: Pick<Webview, "html">) {
  const [html = "", previous] = webview.html.split(PAGE_RELOAD_MARKER);
  const count = previous === undefined ? 0 : Number.parseInt(previous, 10);
  webview.html = `${html}${PAGE_RELOAD_MARKER}${count + 1}-->`;
}

/** What the bridge answers a page through. */
export interface BridgeParts {
  webview: Pick<Webview, "html" | "postMessage">;
  allow: WindowAllowance;
}

function describe(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Answers a page's `vscode-svelte/window` calls: validates each, refuses what is not allowed and settles every call
 * it accepted. `showPage` makes one itself; an extension with its own page shell passes each message to `receive`,
 * and calls `dispose` when the view or panel closes.
 */
export function createWindowBridge({ webview, allow }: BridgeParts) {
  const running = new Map<number, Running>();
  /** The page load whose calls are running; a reload starts another. */
  let currentSession = "";
  let isDisposed = false;

  /** Posts to the page; a webview disposed meanwhile takes nothing, and nothing waits for the answer then. */
  async function send(message: WindowHostMessage) {
    try {
      await webview.postMessage({ [WINDOW_MESSAGE]: message });
    } catch (error) {
      console.warn("A webview did not take a window answer", error);

      // Such as a command result that cannot be serialized: the page still gets an answer
      if (message.kind === HOST_KIND.RESULT) {
        const { session, id } = message;
        await send({
          kind: HOST_KIND.FAILURE,
          session,
          id,
          error: "The result cannot be sent to the page"
        });
      }
    }
  }

  function fail({ session, id, error }: Address & { error: string }) {
    return send({
      kind: HOST_KIND.FAILURE,
      session,
      id,
      error
    });
  }

  /** Cancels what runs; `isAnnounced` also rejects the page's promises. */
  function abort({ isAnnounced }: { isAnnounced: boolean }) {
    for (const [id, { cancellation, end }] of running) {
      running.delete(id);
      cancellation.cancel();
      cancellation.dispose();
      end?.();

      if (isAnnounced) {
        void fail({
          session: currentSession,
          id,
          error: INTERRUPTED
        });
      }
    }
  }

  function showProgress({
    session,
    id,
    options,
    call
  }: Address & {
    options: ProgressOptions;
    call: Running;
  }) {
    const { title, ...rest } = options;
    return window.withProgress(
      {
        ...withoutUndefined(rest),
        ...(title === undefined ? {} : { title: plainText(title) })
      },
      (progress: Progress<ProgressValue>, token: CancellationToken) =>
        new Promise<void>(resolve => {
          // Aborted before VS Code started it
          if (running.get(id) !== call) {
            resolve();
            return;
          }

          call.progress = progress;
          call.end = resolve;
          token.onCancellationRequested(() =>
            send({
              kind: HOST_KIND.PROGRESS_CANCELLED,
              session,
              id
            })
          );
          void send({
            kind: HOST_KIND.PROGRESS_STARTED,
            session,
            id
          });
        })
    );
  }

  async function run({ session, id, call }: Extract<WindowPageMessage, { kind: typeof PAGE_KIND.CALL }>) {
    const refusal = refusalOf({
      allow,
      call
    });
    if (refusal !== undefined) {
      await fail({
        session,
        id,
        error: refusal
      });
      return;
    }

    const started: Running = { cancellation: new CancellationTokenSource() };
    running.set(id, started);
    let answer: WindowHostMessage;
    try {
      const value =
        call.method === WINDOW_METHOD.WITH_PROGRESS
          ? await showProgress({
              session,
              id,
              options: call.args.options,
              call: started
            })
          : await perform({
              call,
              allow,
              token: started.cancellation.token
            });
      answer = {
        kind: HOST_KIND.RESULT,
        session,
        id,
        value
      };
    } catch (error) {
      answer = {
        kind: HOST_KIND.FAILURE,
        session,
        id,
        error: describe(error)
      };
    }

    // An aborted call was answered already, or has nobody left to answer
    if (running.get(id) !== started) {
      return;
    }

    running.delete(id);
    started.cancellation.dispose();
    await send(answer);
  }

  /** Answers a window call. */
  function handle(envelope: unknown) {
    if (!isPageEnvelope(envelope)) {
      if (isAddressedEnvelope(envelope)) {
        const { session, id } = envelope[WINDOW_MESSAGE];
        void fail({
          session,
          id,
          error: "The host does not accept these arguments"
        });
      }

      return;
    }

    const message = envelope[WINDOW_MESSAGE];
    if (message.session !== currentSession) {
      // The page was loaded again: nothing waits for the earlier load's calls
      abort({ isAnnounced: false });
      currentSession = message.session;
    }

    switch (message.kind) {
      case PAGE_KIND.CALL:
        if (!running.has(message.id)) {
          void run(message);
        }

        return;
      case PAGE_KIND.PROGRESS_REPORT: {
        const { message: text, increment } = message;
        running.get(message.id)?.progress?.report({
          ...(text === undefined ? {} : { message: plainText(text) }),
          ...(increment === undefined ? {} : { increment })
        });
        return;
      }

      case PAGE_KIND.PROGRESS_END:
        running.get(message.id)?.end?.();
        return;
    }
  }

  return {
    /**
     * Takes a message from the page, a window call or a development page's reload; `false` leaves it to the extension.
     */
    receive(message: unknown) {
      if (isReloadRequest(message)) {
        if (!isDisposed) {
          reloadPage(webview);
        }

        return true;
      }

      if (!isWindowEnvelope(message)) {
        return false;
      }

      if (!isDisposed) {
        handle(message);
      }

      return true;
    },
    /** Cancels every running call and rejects it in the page. */
    dispose() {
      if (isDisposed) {
        return;
      }

      isDisposed = true;
      abort({ isAnnounced: true });
    }
  };
}
