// @ts-check
// The webviews VS Code owns and resolves through a provider (views and custom editors). Each view type is registered
// with VS Code once, so VS Code never disposes its webviews (and their pages); a generation only rebinds the provider
// the registration forwards to, which then resolves the open ones again.
"use strict";
const { createStore } = require("../swap/kernel.cjs");
const { disposeAll } = require("./disposables.cjs");
const { createShownPages } = require("./webviews/shown-pages.cjs");

/** @typedef {import("./disposables.cjs").Disposable} Disposable */
/** @typedef {import("./generation.cjs").Generation} Generation */
/** @typedef {import("vscode").WebviewView | import("vscode").WebviewPanel} Host */
/**
 * A webview VS Code resolved, remembered until VS Code disposes it.
 * @template P
 * @typedef {object} Surface
 * @property {import("vscode").Webview} webview  The real webview
 * @property {Host} real  What VS Code resolved
 * @property {Host} wrapped  What a provider gets of it
 * @property {KeptType<P>} kept  Its view type
 * @property {string} resolver  Names how it is resolved
 * @property {unknown} request  What that way of resolving takes
 * @property {P | undefined} resolvedBy  The provider that last resolved it
 * @property {Disposable | undefined} subscription  Forgets the surface once VS Code disposes it
 * @property {Disposable | undefined} [visibility]  Discards its page when hidden, if the code does not retain it
 */
/**
 * The one real registration of a view type, for the loader's lifetime.
 * @template P
 * @typedef {object} KeptType
 * @property {P | undefined} provider  The running generation's provider, if it registered one
 * @property {string | undefined} scope  The entrypoint that registered it
 * @property {Set<Surface<P>>} surfaces  Its webviews VS Code resolved and has not disposed yet
 * @property {Disposable[]} owned  The registration and what lives as long as it
 * @property {(() => unknown) | undefined} [onRetired]  Told when the registration ends, so the type is registered anew when asked
 * @property {boolean} [isDiscarding]  Whether the code registers it without `retainContextWhenHidden`
 * @property {boolean} [isFindOff]  Whether the code registers it without `enableFindWidget`
 * @property {boolean} [isSingle]  Whether the code allows one editor of each document
 * @property {(...args: any[]) => any} [route]  What the registration forwards a webview to resolve to
 */
/**
 * How a provider resolves one webview.
 * @typedef {(parts: { provider: any, wrapped: any, request: any, token: import("vscode").CancellationToken, isAgain: boolean }) => any} Resolve
 */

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
 * @param {import("../swap/kernel.cjs").Store} [parts.store]
 * @param {import("./webviews/shown-pages.cjs").ShownPages} [parts.pages]
 */
function createSurfaces(parts) {
  const { vscode, generation, swapMessage, store = createStore(), pages = createShownPages({ store }) } = parts;
  const { types, resolvers } = store.state({
    name: "surfaces",
    create: () => ({
      types: /** @type {Set<KeptType<any>>} */ (new Set()),
      resolvers: /** @type {Map<string, Resolve>} */ (new Map())
    })
  });

  const unbind = store.delegating({
    name: "surfaces.unbind",
    implementation(/** @type {{ kept: KeptType<any>, provider: unknown }} */ { kept, provider }) {
      // A later generation may have rebound the view type already
      if (kept.provider === provider) {
        kept.provider = undefined;
      }
    }
  });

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
   * Lets go of a kept type without ending it: its registration and open webviews stay for another loader's `reclaim`.
   * @param {KeptType<any>} kept
   */
  function release(kept) {
    types.delete(kept);
  }

  /**
   * Takes a type another loader released. Its open webviews are resolved again by `adopt` once a provider is bound,
   * through this generation's own wrappers.
   * @template P
   * @param {KeptType<P>} kept
   * @returns {KeptType<P>}
   */
  function reclaim(kept) {
    kept.provider = undefined;
    kept.scope = undefined;
    for (const surface of kept.surfaces) {
      surface.wrapped = wrapHost(surface.real);
    }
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
      new vscode.Disposable(
        unbind({
          kept,
          provider
        })
      )
    );
  }

  const keepingShownPage = store.facading({
    name: "surfaces.page",
    get: {
      html: (/** @type {import("vscode").Webview} */ webview) => pages.readHtml(webview),
      options: (/** @type {import("vscode").Webview} */ webview) => pages.readOptions(webview)
    },
    set: {
      html: (/** @type {import("vscode").Webview} */ webview, /** @type {string} */ html) =>
        pages.writeHtml(webview, html),
      options: (
        /** @type {import("vscode").Webview} */ webview,
        /** @type {import("vscode").WebviewOptions} */ options
      ) => pages.writeOptions(webview, options)
    }
  });

  /** A new version takes over a webview VS Code keeps. @param {Host} real */
  function hold(real) {
    if (real.webview) {
      pages.hold(real.webview, Object(real).viewType ?? Object(real).title);
    }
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

  const forget = store.delegating({
    name: "surfaces.forget",
    implementation(/** @type {Surface<any>} */ surface) {
      surface.kept.surfaces.delete(surface);
    }
  });

  const hidden = store.delegating({
    name: "surfaces.hidden",
    implementation(/** @type {Surface<any>} */ surface) {
      const isDiscarded = !Object(surface.real).visible && surface.kept.isDiscarding;
      const isOpenAndDiscarded = isDiscarded && surface.kept.surfaces.has(surface);
      if (isOpenAndDiscarded) {
        pages.discard(surface.webview);
      }
    }
  });

  /**
   * @param {object} parts
   * @param {Surface<any>} parts.surface
   * @param {unknown} parts.provider
   * @param {import("vscode").CancellationToken} parts.token
   * @param {boolean} parts.isAgain
   */
  function resolveWith({ surface, provider, token, isAgain }) {
    const { kept, wrapped, resolver, request } = surface;
    const resolve = /** @type {Resolve} */ (resolvers.get(resolver));
    pages.setFind(surface.webview, !kept.isFindOff);
    return generation.run({
      scope: kept.scope,
      task: () =>
        resolve({
          provider,
          wrapped,
          request,
          token,
          isAgain
        })
    });
  }

  /**
   * Remembers a webview VS Code asks to resolve, and resolves it with the bound provider. With no provider bound
   * (between generations) it waits for `adopt`.
   * @template P
   * @param {object} parts
   * @param {KeptType<P>} parts.kept
   * @param {Host} parts.real
   * @param {string} parts.resolver  One given to `resolving`
   * @param {unknown} parts.request
   * @param {import("vscode").CancellationToken} parts.token
   */
  function open({ kept, real, resolver, request, token }) {
    const shown = kept.isSingle ? [...kept.surfaces].find(surface => surface.request === request) : undefined;
    if (shown) {
      // As VS Code does with an editor that allows one of each document: the one already open is shown instead
      Object(shown.real).reveal?.();
      Object(real).dispose?.();
      return undefined;
    }

    /** @type {Surface<P>} */
    const surface = {
      webview: real.webview,
      real,
      wrapped: wrapHost(real),
      kept,
      resolver,
      request,
      resolvedBy: kept.provider,
      subscription: undefined
    };
    // Owned by the loader, not by a generation: the webview outlives them
    surface.subscription = real.onDidDispose(forget(surface));
    const onVisibility = Object(real).onDidChangeVisibility ?? Object(real).onDidChangeViewState;
    surface.visibility = onVisibility?.call(real, hidden(surface));
    kept.surfaces.add(surface);
    const provider = surface.resolvedBy;
    return provider === undefined
      ? undefined
      : resolveWith({
          surface,
          provider,
          token,
          isAgain: false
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
    hold(surface.real);
    await resolveWith({
      surface,
      provider,
      token: NEVER_CANCELLED,
      isAgain: true
    });

    await surface.webview.postMessage({ [swapMessage]: true });
  }

  /** Resolves again the webviews that show `request`. @param {unknown} request */
  async function refresh(request) {
    const shown = [...types].flatMap(kept =>
      [...kept.surfaces].filter(surface => surface.request === request && kept.provider !== undefined)
    );
    await Promise.all(
      shown.map(surface =>
        resolveAgain({
          surface,
          provider: surface.kept.provider
        })
      )
    );
  }

  /**
   * Unregisters a view type.
   * @template P
   * @param {KeptType<P>} kept
   * @returns {unknown[]} The errors the disposes threw
   */
  function retire(kept) {
    types.delete(kept);
    kept.onRetired?.();
    const subscriptions = [...kept.surfaces].map(surface => /** @type {Disposable} */ (surface.subscription));
    const watches = [...kept.surfaces].flatMap(surface => surface.visibility ?? []);
    return disposeAll([...subscriptions, ...watches, ...kept.owned]);
  }

  /** @returns {unknown[]} The errors the disposes threw */
  function dispose() {
    return [...types].flatMap(kept => retire(kept));
  }

  /** How many webviews of the kept types are open. */
  function openCount() {
    return [...types].reduce((count, kept) => count + kept.surfaces.size, 0);
  }

  /** @param {{ resolver: string, resolve: Resolve }} parts */
  function resolving({ resolver, resolve }) {
    resolvers.set(resolver, resolve);
  }

  return {
    keep,
    release,
    reclaim,
    bind,
    resolving,
    open,
    wrapHost,
    hold,
    adopt,
    refresh,
    retire,
    dispose,
    openCount
  };
}

/** @typedef {ReturnType<typeof createSurfaces>} Surfaces */

module.exports = {
  createSurfaces,
  NEVER_CANCELLED
};
