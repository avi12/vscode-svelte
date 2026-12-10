// The webviews VS Code owns and resolves through a provider (views and custom editors). Each view type is registered
// with VS Code once, so VS Code never disposes its webviews (and their pages); a generation only rebinds the provider
// the registration forwards to, which then resolves the open ones again.

import type { CancellationToken, Webview } from "vscode";

import { disposeAll } from "#runtime/live/generation/disposables.ts";
import type { Disposable } from "#runtime/live/generation/disposables.ts";
import type { Generation } from "#runtime/live/generation/generation.ts";
import { createShownPages } from "#runtime/live/webviews/shown-pages.ts";
import { pageSetters } from "#runtime/live/webviews/shown-pages.ts";
import type { ShownPages } from "#runtime/live/webviews/shown-pages.ts";
import { createStore } from "#runtime/swap/kernel.ts";
import type { Store } from "#runtime/swap/kernel.ts";

import type { Host, KeptType, Resolving, Surface } from "./types.ts";

export type { KeptType, ResolveParts } from "./types.ts";

declare module "#runtime/swap/kept-states.ts" {
  interface KeptStates {
    surfaces: {
      types: Set<KeptType<unknown>>;
      resolvers: Map<string, Resolving["resolve"]>;
    };
  }
}

/** Re-resolving a webview that is already showing is never cancelled. */
export const NEVER_CANCELLED: CancellationToken = Object.freeze({
  isCancellationRequested: false,
  onCancellationRequested: () => ({ dispose() {} })
});

/** Keeps the webviews VS Code resolved, for each generation to resolve again. */
export function createSurfaces(parts: {
  /** For its disposable class */
  vscode: Record<"Disposable", new (callOnDispose: () => unknown) => Disposable>;
  generation: Generation;
  /**
   * Keys the message posted to a kept webview's page once the new generation has
   * adopted it
   */
  swapMessage: string;
  store?: Store;
  pages?: ShownPages;
}) {
  const { vscode, generation, swapMessage, store = createStore(), pages = createShownPages({ store }) } = parts;
  const { types, resolvers } = store.state({
    name: "surfaces",
    create: () => ({
      types: new Set<KeptType<unknown>>(),
      resolvers: new Map<string, Resolving["resolve"]>()
    })
  });

  const unbind = store.delegating({
    name: "surfaces.unbind",
    implementation({ kept, provider }: { kept: KeptType<unknown>; provider: unknown }) {
      // A later generation may have rebound the view type already
      if (kept.provider === provider) {
        kept.provider = undefined;
      }
    }
  });

  /**
   * Keeps a new view type.
   * @param register - Registers with VS Code; returns what the type owns
   */
  function keep<Provider>(register: (kept: KeptType<Provider>) => Disposable[]) {
    const kept: KeptType<Provider> = {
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
   */
  function release(kept: KeptType<unknown>) {
    types.delete(kept);
  }

  /**
   * Takes a type another loader released. Its open webviews are resolved again by `adopt` once a provider is bound,
   * through this generation's own wrappers.
   */
  function reclaim<Provider>(kept: KeptType<Provider>) {
    kept.provider = undefined;
    kept.scope = undefined;
    for (const surface of kept.surfaces) {
      surface.wrapped = wrapHost(surface.real);
    }
    types.add(kept);
    return kept;
  }

  /**
   * Binds the running generation's provider to a kept type.
   * @returns The generation's registration, as the extension sees it
   */
  function bind<Provider>({ kept, provider }: { kept: KeptType<Provider>; provider: Provider }) {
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
      html: (webview: Webview) => pages.readHtml(webview),
      options: (webview: Webview) => pages.readOptions(webview)
    },
    set: pageSetters(pages)
  });

  /** A new version takes over a webview VS Code keeps. */
  function hold(real: Host) {
    if (real.webview) {
      pages.hold(real.webview, real.viewType ?? real.title);
    }
  }

  /**
   * What a generation gets of a webview that outlives it: its listeners end with the generation, and setting the page
   * it already shows keeps that page.
   */
  function wrapHost<Kind extends Host>(real: Kind) {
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
    implementation(surface: Surface<unknown>) {
      surface.kept.surfaces.delete(surface);
    }
  });

  const hidden = store.delegating({
    name: "surfaces.hidden",
    implementation(surface: Surface<unknown>) {
      const isDiscarded = !surface.real.visible && surface.kept.isDiscarding;
      const isOpenAndDiscarded = isDiscarded && surface.kept.surfaces.has(surface);
      if (isOpenAndDiscarded) {
        pages.discard(surface.webview);
      }
    }
  });

  function resolveWith({
    surface,
    provider,
    token,
    isAgain
  }: {
    surface: Surface<unknown>;
    provider: unknown;
    token: CancellationToken;
    isAgain: boolean;
  }) {
    const { kept, wrapped, resolver, request } = surface;
    const resolve = resolvers.get(resolver);
    if (!resolve) {
      throw new Error(`Nothing resolves a webview as ${resolver}`);
    }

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
   */
  function open<Provider>({
    kept,
    real,
    resolver,
    request,
    token
  }: {
    kept: KeptType<Provider>;
    real: Host;
    /** One given to `resolving` */
    resolver: string;
    request: unknown;
    token: CancellationToken;
  }) {
    const shown = kept.isSingle ? [...kept.surfaces].find(surface => surface.request === request) : undefined;
    if (shown) {
      // As VS Code does with an editor that allows one of each document: the one already open is shown instead
      if ("reveal" in shown.real) {
        shown.real.reveal?.();
      }

      if ("dispose" in real) {
        real.dispose?.();
      }

      return undefined;
    }

    const surface: Surface<Provider> = {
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
    const onVisibility = "onDidChangeVisibility" in real ? real.onDidChangeVisibility : real.onDidChangeViewState;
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
   * @returns The errors of the webviews that failed to re-resolve
   */
  async function adopt() {
    const adoptions: Promise<void>[] = [];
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

  async function resolveAgain<Provider>({ surface, provider }: { surface: Surface<Provider>; provider: Provider }) {
    hold(surface.real);
    await resolveWith({
      surface,
      provider,
      token: NEVER_CANCELLED,
      isAgain: true
    });

    await surface.webview.postMessage({ [swapMessage]: true });
  }

  /** Resolves again the webviews that show `request`. */
  async function refresh(request: unknown) {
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
   * @returns The errors the disposes threw
   */
  function retire<Provider>(kept: KeptType<Provider>) {
    types.delete(kept);
    kept.onRetired?.();
    const subscriptions = [...kept.surfaces].flatMap(surface => surface.subscription ?? []);
    const watches = [...kept.surfaces].flatMap(surface => surface.visibility ?? []);
    return disposeAll([...subscriptions, ...watches, ...kept.owned]);
  }

  /**
   * Retires every kept type.
   * @returns The errors the disposes threw
   */
  function dispose() {
    return [...types].flatMap(kept => retire(kept));
  }

  /** How many webviews of the kept types are open. */
  function openCount() {
    return [...types].reduce((count, kept) => count + kept.surfaces.size, 0);
  }

  function resolving({ resolver, resolve }: { resolver: string } & Resolving) {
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

/** What `createSurfaces` makes. */
export type Surfaces = ReturnType<typeof createSurfaces>;
