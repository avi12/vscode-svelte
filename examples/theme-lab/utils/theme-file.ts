import { Range, Uri, window, workspace } from "vscode";
import type { Extension } from "vscode";
import * as zod from "zod/mini";

const themeSchema = zod.object({ path: zod.string() });

/** The manifest's contributed themes; this extension contributes at least one. */
const manifestSchema = zod.object({
  contributes: zod.object({ themes: zod.tuple([themeSchema], themeSchema) })
});

/** The file of the first theme the extension contributes, read from its manifest. */
export function themeFileOf(extension: Extension<unknown>) {
  const [theme] = manifestSchema.parse(extension.packageJSON).contributes.themes;
  // Joined to the URI as VS Code does: `vscode-svelte install` points the installed manifest at the source file by a
  // path from the installed folder
  return Uri.joinPath(extension.extensionUri, theme.path);
}

/** Opens the theme file with the value of `colorId` selected, ready to be typed over. */
export async function revealColor({ themeFile, colorId }: { themeFile: Uri; colorId: string }) {
  const document = await workspace.openTextDocument(themeFile);
  // A color id is letters and dots only, so escaping the dots makes it a literal pattern
  const pattern = new RegExp(`"${colorId.replaceAll(".", "\\.")}"\\s*:\\s*"([^"]*)"`, "d");
  const value = pattern.exec(document.getText())?.indices?.[1];
  if (value === undefined) {
    await window.showTextDocument(document);
    void window.showInformationMessage(`The theme does not set ${colorId} yet: add it under "colors".`);
    return;
  }

  const [start, end] = value;
  await window.showTextDocument(document, {
    selection: new Range(document.positionAt(start), document.positionAt(end))
  });
}
