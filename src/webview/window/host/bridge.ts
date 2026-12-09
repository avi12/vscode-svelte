import { CancellationTokenSource } from "vscode";
import type { Webview } from "vscode";

import { createApiBridge } from "#webview/api/host/bridge.ts";
// The host's end of `vscode-svelte/window`, one for each page `showPage` shows
import { failUnlessRunning, INTERRUPTED } from "#webview/api/host/interrupted.ts";
import { HOST_KIND, isAddressedEnvelope, isPageEnvelope, isWindowEnvelope } from "#webview/window/protocol.ts";
import { PAGE_KIND, WINDOW_MESSAGE } from "#webview/window/protocol.ts";
import type { WindowHostMessage, WindowPageMessage } from "#webview/window/protocol.ts";
import { WINDOW_METHOD } from "#webview/window/schema/names.ts";

import { refusalOf, subscriptionRefusalOf } from "./allowance.ts";
import type { WindowAllowance } from "./allowance.ts";
import { perform } from "./perform/perform.ts";
import { showProgress } from "./perform/progress.ts";
import type { Running, ShownProgress } from "./perform/progress.ts";
import { createSubscriptions } from "./subscriptions.ts";
import { plainText } from "./values.ts";

/** Why a call the host can no longer answer fails in the page. */

/** Where a message is addressed. */
interface Address {
  session: string;
  id: number;
}

/** The messages that carry nothing but their address. */
type Notice = typeof HOST_KIND.PROGRESS_STARTED | typeof HOST_KIND.PROGRESS_CANCELLED | typeof HOST_KIND.SUBSCRIBED;

/** What the bridge answers a page through. */
interface BridgeParts {
  webview: Pick<Webview, "postMessage">;
  allow: WindowAllowance;
}

function describe(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Answers a page's `vscode-svelte/window` calls and subscriptions: validates each, refuses what is not allowed and
 * settles every call it accepted. `showPage` makes one itself; an extension with its own page shell passes each message to `receive`,
 * and calls `dispose` when the view or panel closes.
 */
export function createWindowBridge({ webview, allow }: BridgeParts) {
  const running = new Map<number, Running>();
  const subscriptions = createSubscriptions();
  /** The generic api, in its own messages: what `allow.api` names. */
  const api = createApiBridge({
    webview,
    allow: allow.api
  });
  /** The page load whose calls are running; a reload starts another. */
  let currentSession = "";
  let isDisposed = false;

  /** Posts to the page; a webview disposed meanwhile takes nothing, and nothing waits for the answer then. */
  async function send(message: WindowHostMessage) {
    try {
      await webview.postMessage({ [WINDOW_MESSAGE]: message });
    } catch (error) {
      console.warn("A webview did not take a window answer", error);

      // The webview is gone without the bridge having been disposed
      if (message.kind === HOST_KIND.EVENT) {
        subscriptions.stop(message.id);
        return;
      }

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

  /**
   * Cancels what runs and stops listening; `isAnnounced` also rejects the page's promises. Subscriptions are not
   * rejected: the page asks for them again once the next host has taken over.
   */
  function abort({ isAnnounced }: { isAnnounced: boolean }) {
    subscriptions.clear();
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

  /** Tells the page about one of its calls or subscriptions. */
  function notify({ kind, session, id }: Address & { kind: Notice }) {
    void send({
      kind,
      session,
      id
    });
  }

  function progressOf({ session, id, call, options }: Address & Pick<ShownProgress, "call" | "options">) {
    return showProgress({
      options,
      call,
      isRunning: () => running.get(id) === call,
      onStarted: () =>
        notify({
          kind: HOST_KIND.PROGRESS_STARTED,
          session,
          id
        }),
      onCancelled: () =>
        notify({
          kind: HOST_KIND.PROGRESS_CANCELLED,
          session,
          id
        })
    });
  }

  function subscribe({ session, id, subscription }: Extract<WindowPageMessage, { kind: typeof PAGE_KIND.SUBSCRIBE }>) {
    const refusal = subscriptionRefusalOf({
      allow,
      subscription
    });
    if (refusal !== undefined) {
      void fail({
        session,
        id,
        error: refusal
      });
      return;
    }

    try {
      const isNew = subscriptions.start({
        id,
        subscription,
        emit(value) {
          void send({
            kind: HOST_KIND.EVENT,
            session,
            id,
            value
          });
        }
      });
      if (isNew) {
        notify({
          kind: HOST_KIND.SUBSCRIBED,
          session,
          id
        });
      }
    } catch (error) {
      void fail({
        session,
        id,
        error: describe(error)
      });
    }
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
          ? await progressOf({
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
      case PAGE_KIND.SUBSCRIBE:
        subscribe(message);
        return;
      case PAGE_KIND.UNSUBSCRIBE:
        subscriptions.stop(message.id);
        return;
      case PAGE_KIND.CHECK:
        // An answered call left `running` as its answer was posted, so the page hears that answer first
        failUnlessRunning({
          isRunning: running.has(message.id),
          session: message.session,
          id: message.id,
          fail
        });

        return;
    }
  }

  return {
    /**
     * Takes a window call from the page; `false` leaves the message to the extension.
     */
    receive(message: unknown) {
      if (!isWindowEnvelope(message)) {
        return api.receive(message);
      }

      if (!isDisposed) {
        handle(message);
      }

      return true;
    },
    /** Cancels every running call and rejects it in the page, and ends every subscription. */
    dispose() {
      if (isDisposed) {
        return;
      }

      isDisposed = true;
      api.dispose();
      abort({ isAnnounced: true });
    }
  };
}
