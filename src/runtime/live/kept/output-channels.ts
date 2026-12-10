import type { Disposable } from "#runtime/live/generation/disposables.ts";
import type { Generation } from "#runtime/live/generation/generation.ts";
import { createStore } from "#runtime/swap/kernel.ts";
import type { Store } from "#runtime/swap/kernel.ts";

declare module "#runtime/swap/kept-states.ts" {
  interface KeptStates {
    outputChannels: Map<
      string,
      {
        real: Disposable;
        wrapped: Disposable;
      }
    >;
  }
}

/** Stands in for a kept output channel's `dispose`: its logs outlive every generation. */
function ignoreDispose() {}

/** The live `window.createOutputChannel`. */
export function createOutputChannels({
  window,
  generation,
  store = createStore()
}: {
  window: { createOutputChannel(name: string, ...rest: unknown[]): Disposable };
  generation: Generation;
  store?: Store;
}) {
  /** Output channels by name and options. */
  const channels = store.state({
    name: "outputChannels",
    create: () =>
      new Map<
        string,
        {
          real: Disposable;
          wrapped: Disposable;
        }
      >()
  });
  const ignored = store.escape({
    prefix: "outputChannels",
    functions: {
      dispose: ignoreDispose
    }
  });

  /** Forgets every channel, handing over the real ones to dispose. */
  function release() {
    const real = [...channels.values()].map(channel => channel.real);
    channels.clear();
    return real;
  }

  return {
    /**
     * Hands every generation the same channel per name and options, so logs survive swaps; the extension's own
     * `dispose()` on it is ignored until the live API itself is disposed.
     * @param rest - The language id, or `{ log: true }`
     */
    createOutputChannel(name: string, ...rest: unknown[]) {
      const key = JSON.stringify([name, ...rest]);
      const known = channels.get(key);
      if (known !== undefined) {
        return known.wrapped;
      }

      const real = window.createOutputChannel(name, ...rest);
      const wrapped = generation.wrap({
        real,
        overrides: ignored
      });
      const channel = {
        real,
        wrapped
      };
      channels.set(key, channel);
      return channel.wrapped;
    },
    release
  };
}
