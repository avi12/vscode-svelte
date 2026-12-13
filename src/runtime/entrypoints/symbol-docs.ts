// Documents the symbols an extension adds: a hover for the text under the pointer, and the same documentation on the
// completion rows. All of it is disposed with the entrypoint, so a hot swap documents anew
import type { Disposable } from "vscode";

import { cssKeywordDocs } from "#runtime/shared/css-data/docs.ts";
import { htmlAttributeDocs } from "#runtime/shared/html-data/docs.ts";

import type { Register } from "./registrations.ts";
import { enrichSvelteRows, registerRows } from "./symbol-docs/completions.ts";
import { createSymbolDocs } from "./symbol-docs/docs.ts";
import { createOtherHovers } from "./symbol-docs/hovers.ts";
import { novelty } from "./symbol-docs/merge.ts";

const STYLE_LANGUAGES: ReadonlySet<string> = new Set(["css", "scss", "less", "svelte"]);
const MARKUP_LANGUAGES: ReadonlySet<string> = new Set(["html", "svelte"]);

function isLanguageFilter(value: unknown): value is { language: string } {
  return typeof value === "object" && value !== null && "language" in value && typeof value.language === "string";
}

function languagesOf(selector: unknown) {
  const items: unknown[] = [selector].flat(Number.POSITIVE_INFINITY);
  return items.flatMap(item => {
    if (typeof item === "string") {
      return [item];
    }

    return isLanguageFilter(item) ? [item.language] : [];
  });
}

/** Whether a selector reaches a language that has styles. */
export function reachesStyles(selector: Parameters<Register<"symbolDocs">>[0]["definition"]["selector"]) {
  return languagesOf(selector).some(language => STYLE_LANGUAGES.has(language));
}

/** Whether a selector reaches a language that has HTML attributes. */
export function reachesMarkup(selector: Parameters<Register<"symbolDocs">>[0]["definition"]["selector"]) {
  return languagesOf(selector).some(language => MARKUP_LANGUAGES.has(language));
}

/** Registers an entrypoint that documents symbols in the files its selector matches. */
export function symbolDocs({
  vscode,
  definition: {
    selector,
    symbols,
    resolvers,
    propType,
    typeResolvers,
    when = () => true,
    complete = [],
    enrichSvelte = true,
    cssKeywords = true,
    htmlAttributes = true,
    onDocs
  },
  context
}: Parameters<Register<"symbolDocs">>[0]) {
  const isKeywordsOn = cssKeywords && reachesStyles(selector);
  const isAttributesOn = htmlAttributes && reachesMarkup(selector);
  const engine = createSymbolDocs({
    // The keywords come first, so a symbol listed by the extension of the same name replaces them
    symbols: [
      ...(isKeywordsOn ? cssKeywordDocs() : []),
      ...(isAttributesOn ? htmlAttributeDocs() : []),
      ...(symbols ?? [])
    ],
    resolvers,
    propType,
    typeResolvers
  });
  const others = createOtherHovers(vscode);
  const registrations: Disposable[] = [
    vscode.languages.registerHoverProvider(selector, {
      async provideHover(document, position) {
        const place = {
          document,
          position
        };
        const isOwn = others.isOwnQuestion(place);
        const isDocumented = !isOwn && (await when(document));
        if (!isDocumented) {
          return undefined;
        }

        const found = engine.hover({
          text: document.getText(),
          path: document.fileName,
          offset: document.offsetAt(position)
        });
        if (found === null) {
          return undefined;
        }

        // The other providers' pages stay; this one shows only what they do not say, or nothing
        const shown = await others.pagesAt(place);
        const markdown =
          shown.length === 0
            ? found.markdown
            : novelty({
                known: shown,
                page: found.markdown
              });
        return markdown === ""
          ? undefined
          : new vscode.Hover(
              new vscode.MarkdownString(markdown),
              new vscode.Range(document.positionAt(found.start), document.positionAt(found.end))
            );
      }
    })
  ];
  if (complete.length > 0) {
    registrations.push(
      registerRows({
        vscode,
        engine,
        selector,
        when,
        kinds: complete
      })
    );
  }

  let isDisposed = false;
  if (enrichSvelte) {
    enrichSvelteRows({
      vscode,
      engine,
      selector,
      when
    })
      .then(enriching => {
        // A swap that came before the Svelte extension answered leaves nothing behind
        if (isDisposed) {
          enriching?.dispose();
        } else if (enriching) {
          registrations.push(enriching);
        }
      })
      .catch(error => console.error("The Svelte completions could not be documented", error));
  }

  onDocs?.(
    {
      hover: engine.hover,
      markdownFor: engine.markdownFor,
      find: engine.find,
      list: engine.list,
      symbolAt: engine.symbolAt
    },
    context
  );
  return {
    dispose() {
      isDisposed = true;
      for (const registration of registrations) {
        registration.dispose();
      }
    }
  };
}
