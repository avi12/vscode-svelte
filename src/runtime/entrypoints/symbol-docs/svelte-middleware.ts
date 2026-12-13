// The one way an extension takes part in what the Svelte language server answers: it reads the middleware of the server's
// client, which is read on every request, and joins a wrapper that stays in once, so a swap, or another extension that
// wraps the middleware later, never leaves a stale wrapper behind. The docs of symbols and the hooks of other extensions
// (winui-svelte takes its own names out of the rows) go through the same wrapper
import type {
  CancellationToken,
  CompletionContext,
  CompletionItem,
  CompletionList,
  Hover,
  Position,
  TextDocument
} from "vscode";
import type * as vscodeTypes from "vscode";

type Answer<Value> = Promise<Value> | Value;
/** What the language server lists at a place. */
export type SvelteCompletions = CompletionItem[] | CompletionList | null | undefined;
/** What the language server shows on a hover. */
export type SvelteHover = Hover | null | undefined;

type Provide = (
  document: TextDocument,
  position: Position,
  context: CompletionContext,
  token: CancellationToken,
  next: (
    document: TextDocument,
    position: Position,
    context: CompletionContext,
    token: CancellationToken
  ) => Answer<SvelteCompletions>
) => Answer<SvelteCompletions>;
type Resolve = (
  item: CompletionItem,
  token: CancellationToken,
  next: (item: CompletionItem, token: CancellationToken) => Answer<CompletionItem | null | undefined>
) => Answer<CompletionItem | null | undefined>;
type ProvideHover = (
  document: TextDocument,
  position: Position,
  token: CancellationToken,
  next: (document: TextDocument, position: Position, token: CancellationToken) => Answer<SvelteHover>
) => Answer<SvelteHover>;

/** What the Svelte extension's language client is read as: its `middleware` is read on every request. */
interface MiddlewareHolder {
  middleware: {
    provideHover?: ProvideHover | undefined;
    provideCompletionItem?: Provide | undefined;
    resolveCompletionItem?: Resolve | undefined;
  };
}

/** One extension's part in the language server's answers; every method is optional. */
export interface SvelteHook {
  /** Whether the hook applies to a document; every document when absent. */
  matches?(document: TextDocument): Answer<boolean>;
  /** Given what the server listed at a place; answers the list to show, which may be the same one changed in place. */
  provide?(found: { document: TextDocument; position: Position; result: SvelteCompletions }): Answer<SvelteCompletions>;
  /** Told of a row once the server resolved it: `asked` is the row it was asked about, `resolved` the server's answer. */
  resolve?(found: { asked: CompletionItem; resolved: CompletionItem }): void;
  /** Given what the server showed on a hover; answers the hover to show. */
  hover?(found: { document: TextDocument; position: Position; result: SvelteHover }): Answer<SvelteHover>;
}

const SVELTE_EXTENSION = "svelte.svelte-vscode";
// What the middleware is marked with, so a swap finds the wrapper it left and wraps nothing twice
const INSTALLED = Symbol.for("vscode-svelte.symbolDocs.enrichers");

function isMiddlewareHolder(value: unknown): value is MiddlewareHolder {
  return (
    typeof value === "object" &&
    value !== null &&
    "middleware" in value &&
    typeof value.middleware === "object" &&
    value.middleware !== null
  );
}

function isHooks(value: unknown): value is Set<SvelteHook> {
  return value instanceof Set;
}

async function isApplied({ hook, document }: { hook: SvelteHook; document: TextDocument }) {
  return hook.matches === undefined || (await hook.matches(document));
}

function hooksOf({ middleware }: MiddlewareHolder) {
  const marked: Record<symbol, unknown> = middleware;
  const existing = marked[INSTALLED];
  if (isHooks(existing)) {
    return existing;
  }

  const hooks = new Set<SvelteHook>();
  marked[INSTALLED] = hooks;
  const previousProvide = middleware.provideCompletionItem;
  const previousResolve = middleware.resolveCompletionItem;
  const previousHover = middleware.provideHover;
  middleware.provideCompletionItem = async (document, position, context, token, next) => {
    let result = await (previousProvide ?? ((...[doc, pos, ctx, tok, proceed]) => proceed(doc, pos, ctx, tok)))(
      document,
      position,
      context,
      token,
      next
    );
    for (const hook of hooks) {
      if (
        hook.provide !== undefined &&
        (await isApplied({
          hook,
          document
        }))
      ) {
        result = await hook.provide({
          document,
          position,
          result
        });
      }
    }

    return result;
  };
  // A row resolves lazily, and the language server's answer replaces what it was given
  middleware.resolveCompletionItem = async (item, token, next) => {
    const resolved = await (previousResolve ?? ((...[each, tok, proceed]) => proceed(each, tok)))(item, token, next);
    if (resolved) {
      for (const hook of hooks) {
        hook.resolve?.({
          asked: item,
          resolved
        });
      }
    }

    return resolved;
  };
  middleware.provideHover = async (document, position, token, next) => {
    let result = await (previousHover ?? ((...[doc, pos, tok, proceed]) => proceed(doc, pos, tok)))(
      document,
      position,
      token,
      next
    );
    for (const hook of hooks) {
      if (
        hook.hover !== undefined &&
        (await isApplied({
          hook,
          document
        }))
      ) {
        result = await hook.hover({
          document,
          position,
          result
        });
      }
    }

    return result;
  };
  return hooks;
}

/**
 * Joins a hook to the Svelte language server's answers. Nothing happens, and nothing is returned, without the Svelte
 * extension or when its client no longer has a middleware.
 */
export async function joinSvelteMiddleware({ vscode, hook }: { vscode: typeof vscodeTypes; hook: SvelteHook }) {
  const svelte = vscode.extensions.getExtension(SVELTE_EXTENSION);
  if (!svelte) {
    return undefined;
  }

  // The Svelte extension marks this export private and may change it: with it gone, nothing is changed
  const exported: unknown = svelte.isActive ? svelte.exports : await svelte.activate();
  const getClient =
    typeof exported === "object" && exported !== null && "getLanguageServer" in exported
      ? exported.getLanguageServer
      : undefined;
  const client: unknown = typeof getClient === "function" ? getClient() : undefined;
  if (!isMiddlewareHolder(client)) {
    return undefined;
  }

  const hooks = hooksOf(client);
  hooks.add(hook);
  return {
    dispose() {
      hooks.delete(hook);
    }
  };
}
