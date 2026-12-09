// The host's end of the generic api for one page: answers invoke and listen messages against the `vscode` module,
// within the allowance, and ends a component's handles and listeners when the page releases its scope
import * as vscode from "vscode";
import type { Webview } from "vscode";

import {
  API_HOST_KIND,
  API_MESSAGE,
  API_PAGE_KIND,
  isApiAddressedEnvelope,
  isApiEnvelope
} from "#webview/api/protocol.ts";
import type { ApiHostMessage, ApiPageMessage } from "#webview/api/protocol.ts";
import { isApiPageEnvelope } from "#webview/api/protocol.ts";

import type { ApiAllowance } from "./allowance.ts";
import { invoke, listen } from "./dispatch.ts";
import type { ApiModule } from "./dispatch.ts";
import { createHandleStore, hasDispose } from "./handles.ts";
import type { ValueClasses } from "./marshal.ts";
import { valueClassesOf } from "./value-classes.ts";

/** Why a call the host can no longer answer fails in the page. */
const INTERRUPTED = "The extension host stopped answering this call";

/** What the api bridge answers a page through. */
export interface ApiBridgeParts {
  webview: Pick<Webview, "postMessage">;
  allow: ApiAllowance | undefined;
  /** The module the calls run against: `vscode`, unless a test passes its own. */
  module?: ApiModule;
  /** How values cross, by default VS Code's own classes. */
  classes?: ValueClasses;
}

function describe(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

/** Answers a page's generic api messages. `createWindowBridge` makes one; it passes each message to `receive`. */
export function createApiBridge({ webview, allow, module = vscode, classes = valueClassesOf(vscode) }: ApiBridgeParts) {
  const store = createHandleStore();
  const running = new Set<number>();
  let currentSession = "";
  let isDisposed = false;

  async function send(message: ApiHostMessage) {
    try {
      await webview.postMessage({ [API_MESSAGE]: message });
    } catch (error) {
      console.warn("A webview did not take an api answer", error);

      if (message.kind === API_HOST_KIND.EVENT) {
        store.stopListener(message.id);
      }
    }
  }

  function fail({ session, id, error }: { session: string; id: number; error: string }) {
    return send({
      kind: API_HOST_KIND.FAILURE,
      session,
      id,
      error
    });
  }

  async function run(message: Extract<ApiPageMessage, { kind: typeof API_PAGE_KIND.INVOKE }>) {
    const { session, id, scope, target } = message;
    running.add(id);
    let answer: ApiHostMessage;
    try {
      answer = {
        kind: API_HOST_KIND.RESULT,
        session,
        id,
        value: await invoke({
          module,
          classes,
          store,
          allow,
          scope,
          target
        })
      };
    } catch (error) {
      answer = {
        kind: API_HOST_KIND.FAILURE,
        session,
        id,
        error: describe(error)
      };
    }

    const wasRunning = running.delete(id);
    if (!wasRunning || isDisposed) {
      return;
    }

    await send(answer);
  }

  function subscribe(message: Extract<ApiPageMessage, { kind: typeof API_PAGE_KIND.LISTEN }>) {
    const { session, id, scope, path } = message;
    try {
      const disposable = listen({
        module,
        classes,
        store,
        allow,
        scope,
        path,
        emit(value) {
          void send({
            kind: API_HOST_KIND.EVENT,
            session,
            id,
            value
          });
        }
      });
      if (!hasDispose(disposable)) {
        throw new Error(`${path} gave nothing to stop it with`);
      }

      // The page asks again after a host swap, and may have asked this bridge already
      if (
        store.keepListener({
          scope,
          id,
          listener: disposable
        })
      ) {
        void send({
          kind: API_HOST_KIND.SUBSCRIBED,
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

  function handle(envelope: unknown) {
    if (!isApiPageEnvelope(envelope)) {
      if (isApiAddressedEnvelope(envelope)) {
        const { session, id } = envelope[API_MESSAGE];
        void fail({
          session,
          id,
          error: "The host does not accept these arguments"
        });
      }

      return;
    }

    const message = envelope[API_MESSAGE];
    if (message.session !== currentSession) {
      // The page was loaded again: its handles and listeners are no one's
      store.clear();
      running.clear();
      currentSession = message.session;
    }

    switch (message.kind) {
      case API_PAGE_KIND.INVOKE:
        if (!running.has(message.id)) {
          void run(message);
        }

        return;
      case API_PAGE_KIND.LISTEN:
        subscribe(message);
        return;
      case API_PAGE_KIND.UNLISTEN:
        store.stopListener(message.id);
        return;
      case API_PAGE_KIND.RELEASE:
        store.release({
          scope: message.scope,
          handle: message.handle
        });
        return;
      case API_PAGE_KIND.CHECK:
        if (!running.has(message.id)) {
          void fail({
            session: message.session,
            id: message.id,
            error: INTERRUPTED
          });
        }

        return;
    }
  }

  return {
    /** Takes an api message from the page; `false` leaves the message to the next listener. */
    receive(message: unknown) {
      if (!isApiEnvelope(message)) {
        return false;
      }

      if (!isDisposed) {
        handle(message);
      }

      return true;
    },
    /** Ends every handle and listener, and answers no more. */
    dispose() {
      if (isDisposed) {
        return;
      }

      isDisposed = true;
      running.clear();
      store.clear();
    }
  };
}
