// Documents the symbols an extension adds: a hover for the text under the pointer, and the same documentation on the
// completion rows. All of it is disposed with the entrypoint, so a hot swap documents anew
import type { Disposable } from "vscode";

import type { Register } from "./registrations.ts";
import { enrichSvelteRows, registerRows } from "./symbol-docs/completions.ts";
import { createSymbolDocs } from "./symbol-docs/docs.ts";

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
    onDocs
  },
  context
}: Parameters<Register<"symbolDocs">>[0]) {
  const engine = createSymbolDocs({
    symbols,
    resolvers,
    propType,
    typeResolvers
  });
  const registrations: Disposable[] = [
    vscode.languages.registerHoverProvider(selector, {
      async provideHover(document, position) {
        if (!(await when(document))) {
          return undefined;
        }

        const found = engine.hover({
          text: document.getText(),
          path: document.fileName,
          offset: document.offsetAt(position)
        });
        return found === null
          ? undefined
          : new vscode.Hover(
              new vscode.MarkdownString(found.markdown),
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
