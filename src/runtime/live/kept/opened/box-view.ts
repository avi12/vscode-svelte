// One version's view of a `define*` box that outlives it, and what a set-up starts from.

import { disposeAll } from "#runtime/live/generation/disposables.ts";
import type { Disposable } from "#runtime/live/generation/disposables.ts";
import { EVENT_NAME } from "#runtime/live/generation/forward.ts";
import { callMember } from "#runtime/live/kept/api-guards.ts";
import { isDisposable, membersOf } from "#runtime/shared/zod/shapes.ts";
import type { Store } from "#runtime/swap/kernel.ts";

/** What a set-up decides, which the next one starts from scratch. What the user typed is not among them. */
const SET_UP_PROPERTIES = [
  "title",
  "step",
  "totalSteps",
  "enabled",
  "busy",
  "ignoreFocusOut",
  "placeholder",
  "buttons",
  "items",
  "canSelectMany",
  "matchOnDescription",
  "matchOnDetail",
  "keepScrollPosition",
  "password",
  "prompt",
  "validationMessage"
] as const;

/** What the user typed and selected, which the set-up of a box that stayed open does not replace. */
const TYPED_PROPERTIES = new Set(["value", "valueSelection"]);

/**
 * Reads what a box has before any set-up.
 * @param box - A new one
 * @returns Those properties by name
 */
export function initialStateOf(box: object) {
  return Object.fromEntries(SET_UP_PROPERTIES.filter(name => name in box).map(name => [name, membersOf(box)[name]]));
}

/** Puts a box back to how it was before any set-up. */
export function resetState({ box, initial }: { box: object; initial: Record<string, unknown> }) {
  for (const [name, value] of Object.entries(initial)) {
    if (membersOf(box)[name] !== value) {
      Object.assign(box, {
        [name]: value
      });
    }
  }
}

/** What one view holds. */
export interface View {
  /** The box it views */
  box: object;
  /** The listeners added through it */
  subscriptions: Disposable[];
  /** Whether a later version replaced it */
  isRevoked: boolean;
  /** Whether the user already typed in it, until the view shows it */
  isTypedKept: boolean;
}

/** Makes the revocable views through which each version sets a box up. */
export function createBoxViews(store: Store) {
  const call = store.delegating({
    name: "boxView.call",
    implementation({ view, key }: { view: View; key: string | symbol }, ...args: unknown[]) {
      if (view.isRevoked) {
        return {
          dispose() {}
        };
      }

      if (key === "show") {
        view.isTypedKept = false;
      }

      const result = callMember({
        target: view.box,
        name: String(key),
        args
      });
      const isSubscription = EVENT_NAME.test(String(key)) && isDisposable(result);
      if (isSubscription) {
        view.subscriptions.push(result);
      }

      return result;
    }
  });
  const proxied = store.proxying({
    name: "boxView",
    traps: {
      get(view: View, key: string | symbol) {
        const value = membersOf(view.box)[key];
        return typeof value === "function"
          ? call({
              view,
              key
            })
          : value;
      },
      set(view: View, key: string | symbol, value: unknown) {
        const isIgnored = view.isRevoked || (view.isTypedKept && TYPED_PROPERTIES.has(String(key)));
        if (!isIgnored) {
          Object.assign(view.box, {
            [key]: value
          });
        }

        return true;
      }
    }
  });

  return {
    /** One version's access to a box. */
    createBoxView<Box extends object>({ box, isKept }: { box: Box; isKept: boolean }) {
      const record: View = {
        box,
        subscriptions: [],
        isRevoked: false,
        isTypedKept: isKept
      };
      const view: Box = proxied({
        record,
        target: box
      });
      return {
        view,
        record
      };
    },
    /**
     * Ends a view and removes its listeners.
     * @returns What removing them threw
     */
    revoke(view: View) {
      view.isRevoked = true;
      return disposeAll(view.subscriptions.splice(0));
    }
  };
}
