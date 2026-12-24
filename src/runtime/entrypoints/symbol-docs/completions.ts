// The documentation of the completion rows: the rows a language server lists are enriched in place, once, from the
// same entries the hover reads; the rows no provider lists are offered here, with that documentation
import type { CompletionItem, DocumentSelector, TextDocument } from "vscode";
import type * as vscodeTypes from "vscode";

import type { SymbolContext } from "#entrypoint/registrations/symbol-docs.ts";

import { createBuiltinRows, hasBuiltinRows } from "./builtin-rows.ts";
import type { SymbolDocsEngine } from "./docs.ts";
import { hoverTexts } from "./hovers.ts";
import { SymbolKind } from "./locate.generated.ts";
import { mergePages } from "./merge.ts";
import { joinSvelteMiddleware } from "./svelte-middleware.ts";
import type { SvelteCompletions } from "./svelte-middleware.ts";

/** Whether a document is documented at all: the registration's `when`. */
type Enabled = (document: TextDocument) => boolean | Promise<boolean>;
const PLACEHOLDER = "x";
const ROW_KINDS: Readonly<Record<string, keyof typeof vscodeTypes.CompletionItemKind>> = {
  [SymbolKind.CSS_PROPERTY]: "Property",
  [SymbolKind.CSS_CUSTOM_PROPERTY]: "Variable",
  [SymbolKind.CSS_VALUE]: "Value",
  [SymbolKind.CSS_FUNCTION]: "Function",
  [SymbolKind.CSS_AT_RULE]: "Keyword",
  [SymbolKind.CSS_PSEUDO]: "Function",
  [SymbolKind.CSS_UNIT]: "Unit",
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

function itemsOf(result: SvelteCompletions) {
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

/** The names of the symbols listed for the place: the rows this registration offers there. */
function namesListed({ engine, spot }: { engine: SymbolDocsEngine; spot: SymbolContext }) {
  return new Set(
    engine
      .list({
        kind: spot.kind,
        ...(spot.parent === undefined ? {} : { parent: spot.parent })
      })
      .map(({ name }) => name)
  );
}

/** What the server listed without the rows of these names, which are offered with their documentation here. */
function withoutOffered({ result, names }: { result: SvelteCompletions; names: ReadonlySet<string> }) {
  if (names.size === 0 || !result) {
    return result;
  }

  const isList = !Array.isArray(result);
  const kept = (isList ? result.items : result).filter(item => !names.has(labelOf(item)));
  return isList
    ? {
        ...result,
        items: kept
      }
    : kept;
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

/**
 * Gives the rows the Svelte language server lists the documentation written here, through the middleware of its
 * client. The wrapper is put in once and stays; a registration only joins it, so a swap, or another extension that
 * wraps the middleware later, never leaves a stale wrapper behind. Nothing happens without the Svelte extension.
 */
export function enrichSvelteRows({
  vscode,
  engine,
  selector,
  when,
  offered = []
}: {
  vscode: typeof vscodeTypes;
  engine: SymbolDocsEngine;
  selector: DocumentSelector;
  when: Enabled;
  /** The kinds whose listed symbols are offered as rows here: the server's row of the same name is dropped. */
  offered?: readonly SymbolKind[];
}) {
  const contexts = new WeakMap<CompletionItem, SymbolContext>();
  return joinSvelteMiddleware({
    vscode,
    hook: {
      matches: async document => vscode.languages.match(selector, document) > 0 && (await when(document)),
      provide({ document, position, result }) {
        const spot = caretContext({
          engine,
          text: document.getText(),
          path: document.fileName,
          offset: document.offsetAt(position)
        });
        if (spot === null) {
          return result;
        }

        const rest = withoutOffered({
          result,
          names: offered.includes(spot.kind)
            ? namesListed({
                engine,
                spot
              })
            : new Set<string>()
        });
        for (const item of itemsOf(rest)) {
          contexts.set(item, spot);
          enrichItem({
            vscode,
            engine,
            item,
            context: spot
          });
        }

        return rest;
      },
      hover({ document, position, result }) {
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
      // The language client answers with a new object, so the place is read from the row that was asked about
      resolve({ asked, resolved }) {
        const spot = contexts.get(asked) ?? contexts.get(resolved);
        if (spot !== undefined) {
          enrichItem({
            vscode,
            engine,
            item: resolved,
            context: spot
          });
        }
      }
    }
  });
}
