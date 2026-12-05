// @ts-check
"use strict";

/** @typedef {import("../disposables.cjs").Disposable} Disposable */

/** Stands in for a kept output channel's `dispose`: its logs outlive every generation. */
function ignoreDispose() {}

/**
 * The live `window.createOutputChannel`.
 * @param {object} parts
 * @param {{ createOutputChannel(name: string, ...rest: unknown[]): Disposable }} parts.window
 * @param {import("../generation.cjs").Generation} parts.generation
 */
function createOutputChannels({ window, generation }) {
  /** Output channels by name and options. @type {Map<string, { real: Disposable, wrapped: Disposable }>} */
  const channels = new Map();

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
     * @param {string} name
     * @param {...unknown} rest  The language id, or `{ log: true }`
     */
    createOutputChannel(name, ...rest) {
      const key = JSON.stringify([name, ...rest]);
      const known = channels.get(key);
      if (known !== undefined) {
        return known.wrapped;
      }

      const real = window.createOutputChannel(name, ...rest);
      const channel = {
        real,
        wrapped: generation.wrap({
          real,
          overrides: {
            dispose: ignoreDispose
          }
        })
      };
      channels.set(key, channel);
      return channel.wrapped;
    },
    release
  };
}

module.exports = { createOutputChannels };
