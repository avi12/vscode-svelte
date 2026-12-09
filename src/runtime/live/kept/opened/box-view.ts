// One version's view of a `define*` box that outlives it, and what a set-up starts from.

import { disposeAll } from "../../disposables.ts";
import { EVENT_NAME } from "../../forward.ts";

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
 * @param box - A new one
 * @returns What it has before any set-up
 */
export function initialStateOf(box: object): Record<string, unknown> {
  const properties = box as Record<string, unknown>;
  return Object.fromEntries(SET_UP_PROPERTIES.filter(name => name in box).map(name => [name, properties[name]]));
}

/**
 *
 */
export function resetState({ box, initial }: { box: object; initial: Record<string, unknown> }) {
  const properties = box as Record<string, unknown>;
  for (const [name, value] of Object.entries(initial)) {
    if (properties[name] !== value) {
      properties[name] = value;
    }
  }
}

/** What one view holds. */
export interface View {
  /** The box it views */
  box: object;
  /** The listeners added through it */
  subscriptions: import("../../disposables.ts").Disposable[];
  /** Whether a later version replaced it */
  isRevoked: boolean;
  /** Whether the user already typed in it, until the view shows it */
  isTypedKept: boolean;
}

/**
 *
 */
export function createBoxViews(store: import("../../../swap/kernel.ts").Store) {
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

      const result = (view.box as any)[key].apply(view.box, args);
      if (EVENT_NAME.test(String(key))) {
        view.subscriptions.push(result);
      }

      return result;
    }
  });
  const proxied = store.proxying({
    name: "boxView",
    traps: {
      get(view: View, key) {
        const value = (view.box as any)[key];
        return typeof value === "function"
          ? call({
              view,
              key
            })
          : value;
      },
      set(view: View, key, value) {
        const isIgnored = view.isRevoked || (view.isTypedKept && TYPED_PROPERTIES.has(String(key)));
        if (!isIgnored) {
          (view.box as any)[key] = value;
        }

        return true;
      }
    }
  });

  return {
    /** One version's access to a box. */
    createBoxView<Box extends object>({
      box,
      isKept
    }: {
      box: Box;
      isKept: boolean;
    }): {
      view: Box;
      record: View;
    } {
      const record: View = {
        box,
        subscriptions: [],
        isRevoked: false,
        isTypedKept: isKept
      };
      return {
        view: proxied(record, box),
        record
      };
    },
    /** @returns What removing the listeners threw */
    revoke(view: View): unknown[] {
      view.isRevoked = true;
      return disposeAll(view.subscriptions.splice(0));
    }
  };
}
