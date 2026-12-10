// What a kept view type and each of its webviews are

import type { CancellationToken, Webview, WebviewPanel, WebviewView } from "vscode";

import type { Disposable } from "#runtime/live/generation/disposables.ts";

/** What VS Code resolves through a provider. */
export type Host = WebviewView | WebviewPanel;
/** A webview VS Code resolved, remembered until VS Code disposes it. */
export interface Surface<Provider> {
  /** The real webview */
  webview: Webview;
  /** What VS Code resolved */
  real: Host;
  /** What a provider gets of it */
  wrapped: Host;
  /** Its view type */
  kept: KeptType<Provider>;
  /** Names how it is resolved */
  resolver: string;
  /** What that way of resolving takes */
  request: unknown;
  /** The provider that last resolved it */
  resolvedBy: Provider | undefined;
  /** Forgets the surface once VS Code disposes it */
  subscription: Disposable | undefined;
  /** Discards its page when hidden, if the code does not retain it */
  visibility?: Disposable | undefined;
}
/** The one real registration of a view type, for the loader's lifetime. */
export interface KeptType<Provider> {
  /** The running generation's provider, if it registered one */
  provider: Provider | undefined;
  /** The entrypoint that registered it */
  scope: string | undefined;
  /** Its webviews VS Code resolved and has not disposed yet */
  surfaces: Set<Surface<Provider>>;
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
  route?(...args: unknown[]): Thenable<void> | void;
}
/** What a provider is given to resolve one webview; each way of resolving names its own types. */
export interface ResolveParts<Provider = unknown, Wrapped = unknown, Request = unknown> {
  provider: Provider;
  wrapped: Wrapped;
  request: Request;
  token: CancellationToken;
  isAgain: boolean;
}

/** How a provider resolves one webview. */
export interface Resolving {
  resolve(parts: ResolveParts): Thenable<void> | void;
}
