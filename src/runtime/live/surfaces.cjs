// @ts-check
// The webviews VS Code owns and resolves through a provider (views and custom editors). Each view type is registered
// with VS Code once, so VS Code never disposes its webviews (and their pages); a generation only rebinds the provider
// the registration forwards to, which then resolves the open ones again.
"use strict";
const { disposeAll } = require("./disposables.cjs");

/** @typedef {import("./disposables.cjs").Disposable} Disposable */
/** @typedef {import("./generation.cjs").Generation} Generation */
/** @typedef {import("vscode").WebviewView | import("vscode").WebviewPanel} Host */
/**
 * A webview VS Code resolved, remembered until VS Code disposes it.
 * @template P
 * @typedef {object} Surface
 * @property {import("vscode").Webview} webview  The real webview
 * @property {P | undefined} resolvedBy  The provider that last resolved it
 * @property {(provider: P) => unknown} again  Resolves it with another provider
 * @property {Disposable} subscription  Forgets the surface once VS Code disposes it
 * @property {() => boolean} isShown  Whether it is a view on screen
 */
/**
 * The one real registration of a view type, for the loader's lifetime.
 * @template P
 * @typedef {object} KeptType
 * @property {P | undefined} provider  The running generation's provider, if it registered one
 * @property {string | undefined} scope  The entrypoint that registered it
 * @property {Set<Surface<P>>} surfaces  Its webviews VS Code resolved and has not disposed yet
 * @property {Disposable[]} owned  The registration and what lives as long as it
 */
/**
 * How a provider resolves one webview.
 * @template P
 * @template {Host} H
 * @typedef {(parts: { provider: P, wrapped: H }) => any} Resolve
 */

/** A page's script nonces, new at each rendering of the same page. */
const NONCES = /nonce(?:="|-)[^"' ]*/gu;

/** Re-resolving a webview that is already showing is never cancelled. @type {import("vscode").CancellationToken} */
const NEVER_CANCELLED = Object.freeze({
  isCancellationRequested: false,
  onCancellationRequested: () => ({ dispose() {} })
});

/**
 * @param {object} parts
 * @param {{ Disposable: new (callOnDispose: () => unknown) => Disposable }} parts.vscode  For its disposable class
 * @param {Generation} parts.generation
 * @param {string} parts.swapMessage  Keys the message posted to a kept webview's page once the new generation has
 *   adopted it
 */
function createSurfaces({ vscode, generation, swapMessage }) {
  /** @type {Set<KeptType<any>>} */
  const types = new Set();
  /** The webviews being resolved again. @type {WeakSet<object>} */
  const adopting = new WeakSet();

  /**
   * @template P
   * @param {(kept: KeptType<P>) => Disposable[]} register  Registers with VS Code; returns what the type owns
   */
  function keep(register) {
    /** @type {KeptType<P>} */
    const kept = {
      provider: undefined,
      scope: undefined,
      surfaces: new Set(),
      owned: []
    };
    kept.owned = register(kept);
    types.add(kept);
    return kept;
  }

  /**
   * @template P
   * @param {{ kept: KeptType<P>, provider: P }} parts
   * @returns {Disposable} The generation's registration, as the extension sees it
   */
  function bind({ kept, provider }) {
    kept.provider = provider;
    kept.scope = generation.currentScope();
    return generation.track(
      new vscode.Disposable(() => {
        // A later generation may have rebound the view type already
        if (kept.provider === provider) {
          kept.provider = undefined;
        }
      })
    );
  }

  /** The page each webview was first shown by its code, without nonces. @type {WeakMap<import("vscode").Webview, string>} */
  const resolved = new WeakMap();

  /**
   * A provider adopting a webview must not replace the page it shows, which would lose its state.
   * @param {import("vscode").Webview} webview
   */
  function keepingShownPage(webview) {
    return {
      get html() {
        return webview.html;
      },
      set html(html) {
        const isAdopting = adopting.has(webview) && webview.html !== "";
        const page = html.replace(NONCES, "");
        // The page the code first showed there: a new version that shows the same one keeps it, with its state
        const isSamePage = isAdopting && resolved.get(webview) === page;
        const isRemembered = !isAdopting && resolved.has(webview);
        if (!isRemembered) {
          resolved.set(webview, page);
        }

        const isNewPage = webview.html !== html && !isSamePage;
        if (isNewPage) {
          webview.html = html;
        }
      }
    };
  }

  /**
   * What a generation gets of a webview that outlives it: its listeners end with the generation, and setting the page
   * it already shows keeps that page.
   * @template {Host} H
   * @param {H} real
   * @returns {H}
   */
  function wrapHost(real) {
    return generation.wrap({
      real,
      overrides: real.webview && {
        webview: generation.wrap({
          real: real.webview,
          overrides: keepingShownPage(real.webview)
        })
      }
    });
  }

  /**
   * Remembers a webview VS Code asks to resolve, and resolves it with the bound provider. With no provider bound
   * (between generations) it waits for `adopt`.
   * @template P
   * @template {Host} H
   * @param {object} parts
   * @param {KeptType<P>} parts.kept
   * @param {H} parts.real
   * @param {Resolve<P, H>} parts.first
   * @param {Resolve<P, H>} parts.again
   */
  function open({ kept, real, first, again }) {
    const wrapped = wrapHost(real);
    /** @type {Surface<P>} */
    const surface = {
      webview: real.webview,
      isShown: () => Object(real).visible === true,
      resolvedBy: kept.provider,
      again: provider =>
        generation.run({
          scope: kept.scope,
          task: () =>
            again({
              provider,
              wrapped
            })
        }),
      // Owned by the loader, not by a generation: the webview outlives them
      subscription: real.onDidDispose(() => kept.surfaces.delete(surface))
    };
    kept.surfaces.add(surface);
    const provider = surface.resolvedBy;
    return provider === undefined
      ? undefined
      : generation.run({
          scope: kept.scope,
          task: () =>
            first({
              provider,
              wrapped
            })
        });
  }

  /**
   * Re-resolves every live webview with the provider now bound for its type, then tells its page the swap happened.
   * Re-resolving does not reload the page: VS Code skips setting the html it already shows, and the dev page shell is
   * the same every time.
   * @returns {Promise<unknown[]>} The errors of the webviews that failed to re-resolve
   */
  async function adopt() {
    /** @type {Promise<void>[]} */
    const adoptions = [];
    for (const kept of types) {
      const { provider } = kept;
      if (provider === undefined) {
        continue;
      }

      for (const surface of kept.surfaces) {
        if (surface.resolvedBy === provider) {
          continue;
        }

        // Set before awaiting, so overlapping calls adopt each webview once
        surface.resolvedBy = provider;
        adoptions.push(
          resolveAgain({
            surface,
            provider
          })
        );
      }
    }
    const outcomes = await Promise.allSettled(adoptions);
    return outcomes.flatMap(outcome => (outcome.status === "rejected" ? [outcome.reason] : []));
  }

  /**
   * @template P
   * @param {{ surface: Surface<P>, provider: P }} parts
   */
  async function resolveAgain({ surface, provider }) {
    adopting.add(surface.webview);
    try {
      await surface.again(provider);
    } finally {
      adopting.delete(surface.webview);
    }

    await surface.webview.postMessage({ [swapMessage]: true });
  }

  /**
   * Unregisters a view type.
   * @template P
   * @param {KeptType<P>} kept
   * @returns {unknown[]} The errors the disposes threw
   */
  function retire(kept) {
    types.delete(kept);
    return disposeAll([...[...kept.surfaces].map(surface => surface.subscription), ...kept.owned]);
  }

  /** @returns {unknown[]} The errors the disposes threw */
  function dispose() {
    return [...types].flatMap(kept => retire(kept));
  }

  return {
    keep,
    bind,
    open,
    wrapHost,
    adopt,
    retire,
    dispose
  };
}

/** @typedef {ReturnType<typeof createSurfaces>} Surfaces */

module.exports = {
  createSurfaces,
  NEVER_CANCELLED
};
