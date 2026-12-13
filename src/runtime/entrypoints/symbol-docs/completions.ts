// The documentation of the completion rows: the rows a language server lists are enriched in place, once, from the
// same entries the hover reads; the rows no provider lists are offered here, with that documentation
import type {
  CancellationToken,
  CompletionContext,
  CompletionItem,
  CompletionList,
  DocumentSelector,
  Hover,
  Position,
  TextDocument
} from "vscode";
import type * as vscodeTypes from "vscode";

import type { SymbolContext } from "#entrypoint/registrations/symbol-docs.ts";

import { createBuiltinRows, hasBuiltinRows } from "./builtin-rows.ts";
import type { SymbolDocsEngine } from "./docs.ts";
import { hoverTexts } from "./hovers.ts";
import { SymbolKind } from "./locate.generated.ts";
import { mergePages } from "./merge.ts";

/** Whether a document is documented at all: the registration's `when`. */
type Enabled = (document: TextDocument) => boolean | Promise<boolean>;
type Result = CompletionItem[] | CompletionList | null | undefined;
type Answer<Value> = Promise<Value> | Value;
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
  ) => Answer<Result>
) => Answer<Result>;
type Resolve = (
  item: CompletionItem,
  token: CancellationToken,
  next: (item: CompletionItem, token: CancellationToken) => Answer<CompletionItem | null | undefined>
) => Answer<CompletionItem | null | undefined>;

type HoverResult = Hover | null | undefined;
type ProvideHover = (
  document: TextDocument,
  position: Position,
  token: CancellationToken,
  next: (document: TextDocument, position: Position, token: CancellationToken) => Answer<HoverResult>
) => Answer<HoverResult>;

/** What the Svelte extension's language client is read as: its `middleware` is read on every request. */
interface MiddlewareHolder {
  middleware: {
    provideHover?: ProvideHover | undefined;
    provideCompletionItem?: Provide | undefined;
    resolveCompletionItem?: Resolve | undefined;
  };
}

/** One registration's way of enriching the rows of the language server. */
interface Enricher {
  matches(document: TextDocument): Answer<boolean>;
  provided(found: { document: TextDocument; position: Position; result: Result }): void;
  resolved(item: CompletionItem): void;
  /** The hover the language server answered, made one page with the documentation written here. */
  hovered(found: { document: TextDocument; position: Position; result: HoverResult }): HoverResult;
}

const SVELTE_EXTENSION = "svelte.svelte-vscode";
const PLACEHOLDER = "x";
// What the middleware is marked with, so a swap finds the wrapper it left and wraps nothing twice
const INSTALLED = Symbol.for("vscode-svelte.symbolDocs.enrichers");
const ROW_KINDS: Readonly<Record<string, keyof typeof vscodeTypes.CompletionItemKind>> = {
  [SymbolKind.CSS_PROPERTY]: "Property",
  [SymbolKind.CSS_CUSTOM_PROPERTY]: "Variable",
  [SymbolKind.CSS_VALUE]: "Value",
  [SymbolKind.MARKUP_TAG]: "Class",
  [SymbolKind.MARKUP_ATTRIBUTE]: "Property",
  [SymbolKind.MARKUP_ATTRIBUTE_VALUE]: "Value",
  [SymbolKind.MARKUP_DIRECTIVE]: "Keyword",
  [SymbolKind.MARKUP_SNIPPET]: "Snippet",
  [SymbolKind.SCRIPT_MEMBER]: "EnumMember",
  [SymbolKind.SCRIPT_PROPERTY]: "Property",
  [SymbolKind.SCRIPT_STRING]: "Value"
};

function labelOf(item: CompletionItem) {
  return typeof item.label === "string" ? item.label : item.label.label;
}

function itemsOf(result: Result) {
  return Array.isArray(result) ? result : (result?.items ?? []);
}

/**
 * What the cursor is inside, as the symbol a name typed there would be: the partial name, or none yet, is read as
 * one more character so a cursor right after `FluentGlyph.` or `<` has a context too.
 */
export function caretContext({
  engine,
  text,
  path,
  offset
}: {
  engine: SymbolDocsEngine;
  text: string;
  path: string | undefined;
  offset: number;
}) {
  return engine.symbolAt({
    text: `${text.slice(0, offset)}${PLACEHOLDER}${text.slice(offset)}`,
    path,
    offset: offset + PLACEHOLDER.length
  });
}

/** Adds the documentation of the symbol to the row, once: the row keeps what its own provider wrote. */
function enrichItem({
  vscode,
  engine,
  item,
  context
}: {
  vscode: typeof vscodeTypes;
  engine: SymbolDocsEngine;
  item: CompletionItem;
  context: SymbolContext;
}) {
  const doc = engine.docFor({
    ...context,
    name: labelOf(item)
  });
  const markdown = doc === undefined ? undefined : engine.markdownOfDoc(doc);
  if (markdown === undefined) {
    return;
  }

  const { documentation } = item;
  const written = typeof documentation === "string" ? documentation : (documentation?.value ?? "");
  if (written.includes(markdown)) {
    return;
  }

  // One page: the row's own text first, ours with no sentence twice, every link once
  const joined = new vscode.MarkdownString(mergePages([written, markdown]));
  // What the row's own provider allowed its documentation to hold, such as the images of a preview, is kept
  if (typeof documentation === "object") {
    Object.assign(joined, {
      supportHtml: documentation.supportHtml ?? false,
      isTrusted: documentation.isTrusted ?? false,
      supportThemeIcons: documentation.supportThemeIcons ?? false,
      ...(documentation.baseUri === undefined ? {} : { baseUri: documentation.baseUri })
    });
  }

  item.documentation = joined;
}

/** The rows of the listed symbols of the kinds no provider of the language lists, with their documentation. */
export function registerRows({
  vscode,
  engine,
  selector,
  when,
  kinds
}: {
  vscode: typeof vscodeTypes;
  engine: SymbolDocsEngine;
  selector: DocumentSelector;
  when: Enabled;
  kinds: readonly SymbolKind[];
}) {
  const builtin = createBuiltinRows(vscode);
  return vscode.languages.registerCompletionItemProvider(selector, {
    async provideCompletionItems(document, position, token) {
      if (
        builtin.isOwnQuestion({
          document,
          position
        }) ||
        !(await when(document))
      ) {
        return undefined;
      }

      const context = caretContext({
        engine,
        text: document.getText(),
        path: document.fileName,
        offset: document.offsetAt(position)
      });
      if (context === null || !kinds.includes(context.kind)) {
        return undefined;
      }

      // In a stylesheet the built-in service lists its own names: a row of the same name would repeat it
      const listed = hasBuiltinRows(document)
        ? await builtin.labelsAt({
            document,
            position,
            token
          })
        : new Set<string>();
      if (listed === undefined) {
        return undefined;
      }

      return engine
        .list({
          kind: context.kind,
          ...(context.parent === undefined ? {} : { parent: context.parent })
        })
        .filter(doc => !listed.has(doc.name))
        .map(doc => {
          const item = new vscode.CompletionItem(doc.name, vscode.CompletionItemKind[ROW_KINDS[doc.kind] ?? "Text"]);
          item.documentation = new vscode.MarkdownString(engine.markdownOfDoc(doc));
          return item;
        });
    }
  });
}

function isMiddlewareHolder(value: unknown): value is MiddlewareHolder {
  return (
    typeof value === "object" &&
    value !== null &&
    "middleware" in value &&
    typeof value.middleware === "object" &&
    value.middleware !== null
  );
}

function isEnrichers(value: unknown): value is Set<Enricher> {
  return value instanceof Set;
}

function enrichersOf({ middleware }: MiddlewareHolder) {
  const marked: Record<symbol, unknown> = middleware;
  const existing = marked[INSTALLED];
  if (isEnrichers(existing)) {
    return existing;
  }

  const enrichers = new Set<Enricher>();
  marked[INSTALLED] = enrichers;
  const previousProvide = middleware.provideCompletionItem;
  const previousResolve = middleware.resolveCompletionItem;
  const previousHover = middleware.provideHover;
  middleware.provideCompletionItem = async (document, position, context, token, next) => {
    const result = await (previousProvide ?? ((...[doc, pos, ctx, tok, proceed]) => proceed(doc, pos, ctx, tok)))(
      document,
      position,
      context,
      token,
      next
    );
    for (const enricher of enrichers) {
      if (await enricher.matches(document)) {
        enricher.provided({
          document,
          position,
          result
        });
      }
    }

    return result;
  };
  // A row resolves lazily, and the language server's answer replaces the documentation it was given
  middleware.resolveCompletionItem = async (item, token, next) => {
    const resolved = await (previousResolve ?? ((...[each, tok, proceed]) => proceed(each, tok)))(item, token, next);
    if (resolved) {
      for (const enricher of enrichers) {
        enricher.resolved(resolved);
      }
    }

    return resolved;
  };
  // The server's hover and ours are one page: the server's text, ours with nothing twice, every link once
  middleware.provideHover = async (document, position, token, next) => {
    const answered = await (previousHover ?? ((...[doc, pos, tok, proceed]) => proceed(doc, pos, tok)))(
      document,
      position,
      token,
      next
    );
    let result = answered;
    for (const enricher of enrichers) {
      if (await enricher.matches(document)) {
        result = enricher.hovered({
          document,
          position,
          result
        });
      }
    }

    return result;
  };
  return enrichers;
}

/**
 * Gives the rows the Svelte language server lists the documentation written here, through the middleware of its
 * client. The wrapper is put in once and stays; a registration only joins it, so a swap, or another extension that
 * wraps the middleware later, never leaves a stale wrapper behind. Nothing happens without the Svelte extension.
 */
export async function enrichSvelteRows({
  vscode,
  engine,
  selector,
  when
}: {
  vscode: typeof vscodeTypes;
  engine: SymbolDocsEngine;
  selector: DocumentSelector;
  when: Enabled;
}) {
  const svelte = vscode.extensions.getExtension(SVELTE_EXTENSION);
  if (!svelte) {
    return;
  }

  // The Svelte extension marks this export private and may change it: with it gone, nothing is changed
  const exported: unknown = svelte.isActive ? svelte.exports : await svelte.activate();
  const getClient =
    typeof exported === "object" && exported !== null && "getLanguageServer" in exported
      ? exported.getLanguageServer
      : undefined;
  const client: unknown = typeof getClient === "function" ? getClient() : undefined;
  if (!isMiddlewareHolder(client)) {
    return;
  }

  const contexts = new WeakMap<CompletionItem, SymbolContext>();
  const enricher: Enricher = {
    matches: async document => vscode.languages.match(selector, document) > 0 && (await when(document)),
    provided({ document, position, result }) {
      const spot = caretContext({
        engine,
        text: document.getText(),
        path: document.fileName,
        offset: document.offsetAt(position)
      });
      if (spot === null) {
        return;
      }

      for (const item of itemsOf(result)) {
        contexts.set(item, spot);
        enrichItem({
          vscode,
          engine,
          item,
          context: spot
        });
      }
    },
    hovered({ document, position, result }) {
      const found = engine.hover({
        text: document.getText(),
        path: document.fileName,
        offset: document.offsetAt(position)
      });
      if (found === null) {
        return result;
      }

      const written = result === null || result === undefined ? [] : hoverTexts(result);
      return new vscode.Hover(
        new vscode.MarkdownString(mergePages([...written, found.markdown])),
        result?.range ?? new vscode.Range(document.positionAt(found.start), document.positionAt(found.end))
      );
    },
    resolved(item) {
      const spot = contexts.get(item);
      if (spot !== undefined) {
        enrichItem({
          vscode,
          engine,
          item,
          context: spot
        });
      }
    }
  };
  const enrichers = enrichersOf(client);
  enrichers.add(enricher);
  return {
    dispose() {
      enrichers.delete(enricher);
    }
  };
}
