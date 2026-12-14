import { Hover, Range } from "vscode";
import { cssValuePictures } from "vscode-svelte/css-values";
import { defineHoverProvider } from "vscode-svelte/entrypoints";
import { previewMarkdown } from "vscode-svelte/markdown";

const SCALE = 3;

// A gradient, shadow, easing or font value draws itself under the pointer
export default defineHoverProvider({
  selector: ["css", "scss", "less", "svelte"],
  createProvider: () => ({
    provideHover(document, position) {
      const offset = document.offsetAt(position);
      const picture = cssValuePictures({
        text: document.getText(),
        path: document.uri.fsPath,
        scale: SCALE
      }).find(({ start, end }) => start <= offset && offset <= end);
      if (picture === undefined) {
        return undefined;
      }

      const image = `data:image/svg+xml;base64,${Buffer.from(picture.svg).toString("base64")}`;
      return new Hover(
        previewMarkdown(`![${picture.property}](${image})`),
        new Range(document.positionAt(picture.start), document.positionAt(picture.end))
      );
    }
  })
});
