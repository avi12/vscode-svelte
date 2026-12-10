import type {
  CancellationToken,
  window as vscodeWindow,
  WebviewView,
  WebviewViewProvider,
  WebviewViewResolveContext
} from "vscode";

import type { Disposable } from "#runtime/live/generation/disposables.ts";
import { leaveViews, takeView } from "#runtime/live/webviews/handoff.ts";
import { viewOptions, wantView } from "#runtime/live/webviews/registration-options.ts";
import { lazyGuard } from "#runtime/shared/zod/guard.ts";
import { createStore } from "#runtime/swap/kernel.ts";
import type { Store } from "#runtime/swap/kernel.ts";

import type { Surfaces } from "./surfaces.ts";
import type { KeptType, ResolveParts } from "./surfaces.ts";

declare module "#runtime/swap/kept-states.ts" {
  interface KeptStates {
    views: Map<string, KeptViewType>;
  }
}

const isResolveContext = lazyGuard(z =>
  z.custom<WebviewViewResolveContext>(value => typeof value === "object" && value !== null)
);

/** Names how a view is resolved. */
const RESOLVER = "view";

type Provider = WebviewViewProvider;
type KeptViewType = KeptType<Provider>;
type ViewOptions = Parameters<typeof vscodeWindow.registerWebviewViewProvider>[2];
/** The signature of `window.registerWebviewViewProvider`. */
export type Register = (viewType: string, provider: Provider, options?: ViewOptions) => Disposable;

/** The live `window.registerWebviewViewProvider`. */
export function createViewRegistrar({
  window,
  surfaces,
  store = createStore()
}: {
  window: {
    registerWebviewViewProvider: Register;
  };
  surfaces: Surfaces;
  store?: Store;
}) {
  const viewTypes = store.state({
    name: "views",
    create: () => new Map<string, KeptViewType>()
  });

  surfaces.resolving({
    resolver: RESOLVER,
    resolve({ provider, wrapped, request, token, isAgain }: ResolveParts<Provider, WebviewView, unknown>) {
      const isFirst = !isAgain && isResolveContext(request);
      return provider.resolveWebviewView(wrapped, isFirst ? request : { state: undefined }, token);
    }
  });
  const resolveView = store.delegating({
    name: "views.resolve",
    implementation: (kept: KeptViewType, view: WebviewView, context: unknown, token: CancellationToken) =>
      surfaces.open({
        kept,
        real: view,
        resolver: RESOLVER,
        request: context,
        token
      })
  });

  const forgetting = store.delegating({
    name: "views.forget",
    implementation: (viewType: string) => viewTypes.delete(viewType)
  });

  /**
   * The kept type of a view type: the one a predecessor left, whose open views this version resolves again, or a new
   * registration with VS Code. The stand-in forwards to `route`, which the loader that holds the type sets.
   */
  function keepViewType(viewType: string) {
    const handed = takeView(viewType);
    const kept = handed
      ? surfaces.reclaim(handed)
      : surfaces.keep((type: KeptViewType) => {
          const standIn = {
            resolveWebviewView: (view: WebviewView, context: unknown, token: CancellationToken) =>
              type.route?.(view, context, token)
          };
          return [window.registerWebviewViewProvider(viewType, standIn, viewOptions())];
        });
    kept.route = resolveView(kept);
    kept.onRetired = forgetting(viewType);
    viewTypes.set(viewType, kept);
    return kept;
  }

  return store.escape({
    prefix: "views",
    functions: {
      /** The ids of the registered views on screen. */
      visibleViews: () =>
        [...viewTypes].flatMap(([viewType, kept]) =>
          [...kept.surfaces].some(surface => surface.real.visible === true) ? [viewType] : []
        ),
      /**
       * Leaves the view types for the loader of the renamed extension, which takes them with their open views.
       * @returns How many pages stay open in them
       */
      handOff() {
        const left = new Map(viewTypes);
        let pages = 0;
        for (const [viewType, kept] of left) {
          pages += kept.surfaces.size;
          surfaces.release(kept);
          kept.onRetired = undefined;
          viewTypes.delete(viewType);
        }
        leaveViews(left);
        return pages;
      },
      /**
       * Registers a view type with VS Code once for the loader's lifetime; each generation only rebinds the provider the
       * registration forwards to.
       */
      registerWebviewViewProvider(viewType: string, provider: Provider, options?: ViewOptions) {
        const kept = viewTypes.get(viewType) ?? keepViewType(viewType);
        wantView({
          kept,
          options
        });
        return surfaces.bind({
          kept,
          provider
        });
      }
    }
  });
}
