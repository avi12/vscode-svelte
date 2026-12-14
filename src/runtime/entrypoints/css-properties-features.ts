// The features of the custom properties an extension lists, beyond the inlay hints: `var()` completion that drops what
// the property cannot take and puts what fits first, and a diagnostic on the name of a `var()` that cannot fit
import type { DocumentSelector, TextDocument } from "vscode";
import type * as vscodeTypes from "vscode";

import type { CssCustomProperty } from "#runtime/shared/css-custom-properties/custom-property.generated.ts";
import { cssVarDiagnostics } from "#runtime/shared/css-custom-properties/diagnostics.generated.ts";
import { cssVarFit, VarFit } from "#runtime/shared/css-custom-properties/fit.generated.ts";
import { customPropertyPicture } from "#runtime/shared/css-custom-properties/picture.generated.ts";
import { varSite } from "#runtime/shared/css-custom-properties/references.generated.ts";
import { svgDataUri } from "#runtime/shared/svg-data-uri.ts";

/** The text before the cursor ends inside the name of a `var()`. */
const OPEN_VAR = /\bvar\(\s*(?<typed>--[\w-]*)$/u;
const FITS_FIRST = "0";
const UNKNOWN_AFTER = "1";

type Properties = () => readonly CssCustomProperty[];

function rowOf({
  vscode,
  defined,
  property,
  fit
}: {
  vscode: typeof vscodeTypes;
  defined: CssCustomProperty;
  property: string | undefined;
  fit: VarFit;
}) {
  const item = new vscode.CompletionItem(defined.name, vscode.CompletionItemKind.Variable);
  item.sortText = `${fit === VarFit.FITS ? FITS_FIRST : UNKNOWN_AFTER}${defined.name}`;

  if (defined.syntax !== undefined) {
    item.detail = defined.syntax;
  }

  const svg = customPropertyPicture({
    property: property ?? defined.name,
    defined
  });
  const image = svg === undefined ? "" : `![](${svgDataUri(svg)})\n\n`;
  const documentation = `${image}${defined.description ?? ""}`;
  if (documentation.length > 0) {
    item.documentation = new vscode.MarkdownString(documentation);
  }

  return item;
}

/** The `var()` completion: the custom properties the property being written takes, those that fit before the rest. */
export function registerVarCompletion({
  vscode,
  selector,
  properties
}: {
  vscode: typeof vscodeTypes;
  selector: DocumentSelector;
  properties: Properties;
}) {
  return vscode.languages.registerCompletionItemProvider(
    selector,
    {
      provideCompletionItems(document: TextDocument, position) {
        const before = document.getText(new vscode.Range(new vscode.Position(position.line, 0), position));
        const open = OPEN_VAR.exec(before);
        if (open === null) {
          return undefined;
        }

        const text = document.getText();
        const site = varSite({
          text,
          path: document.fileName,
          offset: document.offsetAt(position) - open[0].length
        });
        if (site === undefined) {
          return undefined;
        }

        return properties().flatMap(defined => {
          const fit = cssVarFit({
            property: site.property,
            syntax: defined.syntax
          });
          return fit === VarFit.UNFIT
            ? []
            : [
                rowOf({
                  vscode,
                  defined,
                  property: site.property,
                  fit
                })
              ];
        });
      }
    },
    "-",
    "("
  );
}

/** The diagnostics of the `var()` that name a custom property the property they are a value of cannot take. */
export function registerVarDiagnostics({
  vscode,
  selector,
  properties
}: {
  vscode: typeof vscodeTypes;
  selector: DocumentSelector;
  properties: Properties;
}) {
  const collection = vscode.languages.createDiagnosticCollection("cssProperties");
  function refresh(document: TextDocument) {
    if (vscode.languages.match(selector, document) === 0) {
      return;
    }

    collection.set(
      document.uri,
      cssVarDiagnostics({
        text: document.getText(),
        path: document.fileName,
        properties: properties()
      }).map(
        ({ start, end, message }) =>
          new vscode.Diagnostic(
            new vscode.Range(document.positionAt(start), document.positionAt(end)),
            message,
            vscode.DiagnosticSeverity.Warning
          )
      )
    );
  }

  for (const document of vscode.workspace.textDocuments) {
    refresh(document);
  }

  return vscode.Disposable.from(
    collection,
    vscode.workspace.onDidOpenTextDocument(refresh),
    vscode.workspace.onDidChangeTextDocument(({ document }) => refresh(document)),
    vscode.workspace.onDidCloseTextDocument(({ uri }) => collection.delete(uri))
  );
}
