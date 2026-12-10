// Terminals outlive their generation, with each pseudoterminal behind a relay that moves to the next one's.

import { isObject } from "#runtime/shared/zod/shapes.ts";
import type { Store } from "#runtime/swap/kernel.ts";

import { isPseudoterminal } from "./api-guards.ts";
import type { KeptWindow } from "./index.ts";
import { terminalKey } from "./keys.ts";
import type { createPtyRelays, Relay } from "./pty-relay.ts";
import { createKeptResources, required } from "./resources.ts";
import type { Entry, Resource } from "./resources.ts";

/** Keeps the terminals, moving each one's pseudoterminal to the next generation's. */
export function createTerminals({
  window,
  ptys,
  relays,
  scopeOf,
  store,
  entries
}: {
  window: KeptWindow;
  ptys: ReturnType<typeof createPtyRelays>;
  /** The pseudoterminal each terminal runs */
  relays: WeakMap<Resource, Relay>;
  scopeOf: () => string | undefined;
  store: Store;
  entries: Set<Entry<Resource>>;
}) {
  /** Never disposed for the extension: the user may be using them. */
  const resources = createKeptResources({
    scopeOf,
    isGone: (terminal: Resource) => terminal.exitStatus !== undefined,
    store,
    entries
  });

  /** `window.createTerminal`, with a pseudoterminal behind a relay. */
  function create(args: unknown[]) {
    const [options] = args;
    const given = isObject(options) ? options["pty"] : undefined;
    const pty = isPseudoterminal(given) ? given : undefined;
    return resources.claim({
      key: terminalKey(args),
      create() {
        if (!pty) {
          return required({
            namespace: window,
            name: "createTerminal"
          })(...args);
        }

        const relayed = ptys.create(pty);
        const terminal = required({
          namespace: window,
          name: "createTerminal"
        })({
          ...(isObject(options) && options),
          pty: relayed.pty
        });
        relays.set(terminal, relayed.relay);
        return terminal;
      },
      adopt(terminal) {
        const relay = relays.get(terminal);
        const isRelayed = pty && relay;
        if (isRelayed) {
          ptys.swap({
            relay,
            next: pty
          });
        }
      }
    });
  }

  return {
    create,
    resources
  };
}
