// The picture of a custom property where a `var()` reads it: a swatch in the gutter of its line and in its hover
import type { DocumentSelector, TextDocument, TextEditor, TextEditorDecorationType } from "vscode";
import type * as vscodeTypes from "vscode";

import type { CssCustomProperty } from "#runtime/shared/css-custom-properties/custom-property.generated.ts";
import { cssVarReferences } from "#runtime/shared/css-custom-properties/references.generated.ts";
import { svgDataUri } from "#runtime/shared/svg-data-uri.ts";

type Properties = () => readonly CssCustomProperty[];

function valueOf({ light, dark }: CssCustomProperty) {
  if (light === undefined) {
    return undefined;
  }

  return dark === undefined || dark === light ? light : `${light} | ${dark}`;
}

/** The hover of a `var()`'s name: the custom property's picture, value and description. */
export function registerVarHover({
  vscode,
  selector,
  properties
}: {
  vscode: typeof vscodeTypes;
  selector: DocumentSelector;
  properties: Properties;
}) {
  return vscode.languages.registerHoverProvider(selector, {
    provideHover(document: TextDocument, position) {
      const offset = document.offsetAt(position);
      const found = cssVarReferences({
        text: document.getText(),
        path: document.fileName,
        properties: properties()
      }).find(({ start, end }) => offset >= start && offset <= end);
      if (found?.defined === undefined) {
        return undefined;
      }

      const value = valueOf(found.defined);
      const lines = [
        found.picture === undefined ? "" : `![](${svgDataUri(found.picture)})`,
        value === undefined ? `**${found.name}**` : `**${found.name}**: \`${value}\``,
        found.defined.description ?? ""
      ].filter(line => line.length > 0);
      return new vscode.Hover(
        new vscode.MarkdownString(lines.join("\n\n")),
        new vscode.Range(document.positionAt(found.start), document.positionAt(found.end))
      );
    }
  });
}

/** A swatch in the gutter of each line that has a `var()` of a custom property with a picture. */
export function registerVarGutter({
  vscode,
  selector,
  properties
}: {
  vscode: typeof vscodeTypes;
  selector: DocumentSelector;
  properties: Properties;
}) {
  // One decoration type for each picture drawn so far
  const types = new Map<string, TextEditorDecorationType>();
  function typeOf(svg: string) {
    const known = types.get(svg);
    if (known !== undefined) {
      return known;
    }

    const made = vscode.window.createTextEditorDecorationType({
      gutterIconPath: vscode.Uri.parse(svgDataUri(svg)),
      gutterIconSize: "contain"
    });
    types.set(svg, made);
    return made;
  }

  function draw(editor: TextEditor) {
    const { document } = editor;
    if (vscode.languages.match(selector, document) === 0) {
      return;
    }

    const drawn = new Map<string, InstanceType<typeof vscode.Range>[]>();
    for (const { start, end, picture } of cssVarReferences({
      text: document.getText(),
      path: document.fileName,
      properties: properties()
    })) {
      if (picture !== undefined) {
        drawn.set(picture, [
          ...(drawn.get(picture) ?? []),
          new vscode.Range(document.positionAt(start), document.positionAt(end))
        ]);
      }
    }

    for (const svg of drawn.keys()) {
      typeOf(svg);
    }

    for (const [svg, type] of types) {
      editor.setDecorations(type, drawn.get(svg) ?? []);
    }
  }

  function drawAll() {
    for (const editor of vscode.window.visibleTextEditors) {
      draw(editor);
    }
  }

  drawAll();
  return vscode.Disposable.from(
    vscode.window.onDidChangeVisibleTextEditors(drawAll),
    vscode.workspace.onDidChangeTextDocument(drawAll),
    vscode.workspace.onDidChangeConfiguration(drawAll),
    {
      dispose() {
        for (const type of types.values()) {
          type.dispose();
        }

        types.clear();
      }
    }
  );
}
