// Documents the symbols an extension adds: a hover for the text under the pointer, and the same documentation on the
// completion rows. All of it is disposed with the entrypoint, so a hot swap documents anew
import type { Disposable } from "vscode";

import type { Register } from "./registrations.ts";
import { enrichSvelteRows, registerRows } from "./symbol-docs/completions.ts";
import { createSymbolDocs } from "./symbol-docs/docs.ts";
import { createOtherHovers } from "./symbol-docs/hovers.ts";
import { novelty } from "./symbol-docs/merge.ts";
import { packsOf } from "./symbol-docs/packs.ts";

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
    cssKeywords,
    htmlAttributes,
    onDocs
  },
  context
}: Parameters<Register<"symbolDocs">>[0]) {
  const engine = createSymbolDocs({
    // The packs come first, so a symbol listed by the extension of the same name replaces them
    symbols: [
      ...packsOf({
        selector,
        options: {
          cssKeywords,
          htmlAttributes
        }
      }).flatMap(pack => pack.docs()),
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
      when,
      offered: complete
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
