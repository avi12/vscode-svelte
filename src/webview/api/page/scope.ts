// A scope is what a component's VS Code objects and listeners live in: dispose it and the host releases them all
import { releaseApi } from "./client.ts";

/** The lifetime of a component's handles and listeners; `onDestroy(scope.dispose)` ties it to the component. */
export interface ApiScope extends Disposable {
  /** The opaque id the host keys the scope by. */
  readonly id: string;
  /** Ends every handle and listener of the scope, once. */
  dispose(): void;
}

/** Makes a scope. A page that needs no per-component lifetime uses {@link pageScope}. */
export function createScope() {
  const id = crypto.randomUUID();
  let isDisposed = false;

  function dispose() {
    if (isDisposed) {
      return;
    }

    isDisposed = true;
    releaseApi({ scope: id });
  }

  const scope: ApiScope = {
    id,
    dispose,
    [Symbol.dispose]: dispose
  };
  return scope;
}

let page: ApiScope | undefined;

/** The scope of the whole page: it ends with the page. */
export function pageScope() {
  page ??= createScope();
  return page;
}
