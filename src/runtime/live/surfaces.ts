// The webviews VS Code owns and resolves through a provider (views and custom editors). Each view type is registered
// with VS Code once, so VS Code never disposes its webviews (and their pages); a generation only rebinds the provider
// the registration forwards to, which then resolves the open ones again.

import { createStore } from "../swap/kernel.ts";
import { disposeAll } from "./disposables.ts";
import type { Disposable } from "./disposables.ts";
import type { Generation } from "./generation.ts";
import { createShownPages } from "./webviews/shown-pages.ts";

type Host = import("vscode").WebviewView | import("vscode").WebviewPanel;
/** A webview VS Code resolved, remembered until VS Code disposes it. */
interface Surface<P> {
  /** The real webview */
  webview: import("vscode").Webview;
  /** What VS Code resolved */
  real: Host;
  /** What a provider gets of it */
  wrapped: Host;
  /** Its view type */
  kept: KeptType<P>;
  /** Names how it is resolved */
  resolver: string;
  /** What that way of resolving takes */
  request: unknown;
  /** The provider that last resolved it */
  resolvedBy: P | undefined;
  /** Forgets the surface once VS Code disposes it */
  subscription: Disposable | undefined;
  /** Discards its page when hidden, if the code does not retain it */
  visibility?: Disposable | undefined;
}
/** The one real registration of a view type, for the loader's lifetime. */
export interface KeptType<P> {
  /** The running generation's provider, if it registered one */
  provider: P | undefined;
  /** The entrypoint that registered it */
  scope: string | undefined;
  /** Its webviews VS Code resolved and has not disposed yet */
  surfaces: Set<Surface<P>>;
  /** The registration and what lives as long as it */
  owned: Disposable[];
  /** Told when the registration ends, so the type is registered anew when asked */
  onRetired?: (() => unknown) | undefined;
  /** Whether the code registers it without `retainContextWhenHidden` */
  isDiscarding?: boolean;
  /** Whether the code registers it without `enableFindWidget` */
  isFindOff?: boolean;
  /** Whether the code allows one editor of each document */
  isSingle?: boolean;
  /** What the registration forwards a webview to resolve to */
  route?: (...args: any[]) => any;
}
/** How a provider resolves one webview. */
type Resolve = (parts: {
  provider: any;
  wrapped: any;
  request: any;
  token: import("vscode").CancellationToken;
  isAgain: boolean;
}) => any;

/** Re-resolving a webview that is already showing is never cancelled. */
export const NEVER_CANCELLED: import("vscode").CancellationToken = Object.freeze({
  isCancellationRequested: false,
  onCancellationRequested: () => ({ dispose() {} })
});

/**
 *
 */
export function createSurfaces(parts: {
  /** For its disposable class */
  vscode: { Disposable: new (callOnDispose: () => unknown) => Disposable };
  generation: Generation;
  /**
   * Keys the message posted to a kept webview's page once the new generation has
   * adopted it
   */
  swapMessage: string;
  store?: import("../swap/kernel.ts").Store;
  pages?: import("./webviews/shown-pages.ts").ShownPages;
}) {
  const { vscode, generation, swapMessage, store = createStore(), pages = createShownPages({ store }) } = parts;
  const { types, resolvers } = store.state({
    name: "surfaces",
    create: () => ({
      types: new Set() as Set<KeptType<any>>,
      resolvers: new Map() as Map<string, Resolve>
    })
  });

  const unbind = store.delegating({
    name: "surfaces.unbind",
    implementation({ kept, provider }: { kept: KeptType<any>; provider: unknown }) {
      // A later generation may have rebound the view type already
      if (kept.provider === provider) {
        kept.provider = undefined;
      }
    }
  });

  /** @param register - Registers with VS Code; returns what the type owns */
  function keep<P>(register: (kept: KeptType<P>) => Disposable[]) {
    const kept: KeptType<P> = {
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
  function release(kept: KeptType<any>) {
    types.delete(kept);
  }

  /**
   * Takes a type another loader released. Its open webviews are resolved again by `adopt` once a provider is bound,
   * through this generation's own wrappers.
   */
  function reclaim<P>(kept: KeptType<P>): KeptType<P> {
    kept.provider = undefined;
    kept.scope = undefined;
    for (const surface of kept.surfaces) {
      surface.wrapped = wrapHost(surface.real);
    }
    types.add(kept);
    return kept;
  }

  /** @returns The generation's registration, as the extension sees it */
  function bind<P>({ kept, provider }: { kept: KeptType<P>; provider: P }): Disposable {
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
      html: (webview: import("vscode").Webview) => pages.readHtml(webview),
      options: (webview: import("vscode").Webview) => pages.readOptions(webview)
    },
    set: {
      html: (webview: import("vscode").Webview, html: string) => pages.writeHtml(webview, html),
      options: (webview: import("vscode").Webview, options: import("vscode").WebviewOptions) =>
        pages.writeOptions(webview, options)
    }
  });

  /** A new version takes over a webview VS Code keeps. */
  function hold(real: Host) {
    if (real.webview) {
      pages.hold(real.webview, Object(real).viewType ?? Object(real).title);
    }
  }

  /**
   * What a generation gets of a webview that outlives it: its listeners end with the generation, and setting the page
   * it already shows keeps that page.
   */
  function wrapHost<H extends Host>(real: H): H {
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
    implementation(surface: Surface<any>) {
      surface.kept.surfaces.delete(surface);
    }
  });

  const hidden = store.delegating({
    name: "surfaces.hidden",
    implementation(surface: Surface<any>) {
      const isDiscarded = !Object(surface.real).visible && surface.kept.isDiscarding;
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
    surface: Surface<any>;
    provider: unknown;
    token: import("vscode").CancellationToken;
    isAgain: boolean;
  }) {
    const { kept, wrapped, resolver, request } = surface;
    const resolve = resolvers.get(resolver) as Resolve;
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
  function open<P>({
    kept,
    real,
    resolver,
    request,
    token
  }: {
    kept: KeptType<P>;
    real: Host;
    /** One given to `resolving` */
    resolver: string;
    request: unknown;
    token: import("vscode").CancellationToken;
  }) {
    const shown = kept.isSingle ? [...kept.surfaces].find(surface => surface.request === request) : undefined;
    if (shown) {
      // As VS Code does with an editor that allows one of each document: the one already open is shown instead
      Object(shown.real).reveal?.();
      Object(real).dispose?.();
      return undefined;
    }

    const surface: Surface<P> = {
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
   * @returns The errors of the webviews that failed to re-resolve
   */
  async function adopt(): Promise<unknown[]> {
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

  async function resolveAgain<P>({ surface, provider }: { surface: Surface<P>; provider: P }) {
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
  function retire<P>(kept: KeptType<P>): unknown[] {
    types.delete(kept);
    kept.onRetired?.();
    const subscriptions = [...kept.surfaces].map(surface => surface.subscription as Disposable);
    const watches = [...kept.surfaces].flatMap(surface => surface.visibility ?? []);
    return disposeAll([...subscriptions, ...watches, ...kept.owned]);
  }

  /** @returns The errors the disposes threw */
  function dispose(): unknown[] {
    return [...types].flatMap(kept => retire(kept));
  }

  /** How many webviews of the kept types are open. */
  function openCount() {
    return [...types].reduce((count, kept) => count + kept.surfaces.size, 0);
  }

  function resolving({ resolver, resolve }: { resolver: string; resolve: Resolve }) {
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

/**
 *
 */
export type Surfaces = ReturnType<typeof createSurfaces>;
