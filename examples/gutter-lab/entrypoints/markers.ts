import { window } from "vscode";
import { defineMarkers, GutterAlignment } from "vscode-svelte/entrypoint";

import { todoOffsets } from "@/utils/scan.ts";

// A marker per `TODO`: a click asks to resolve it; the popup, a CodeLens and the line number's right-click menu reach it
export default defineMarkers({
  selector: {
    language: "markdown"
  },
  hasCodeLens: true,
  lineMenuCommand: "gutterLab.lineActions",
  run: document =>
    todoOffsets(document.getText()).map(offset => ({
      offset,
      icon: {
        text: "!",
        color: "#e5c07b"
      },
      label: "Resolve this TODO",
      tooltip: "A TODO",
      popup: "Press **Resolve this TODO** or pick an entry below",
      alignment: GutterAlignment.FIT,
      onClick: ({ line }) => window.showInformationMessage(`Resolving the TODO of line ${line + 1}`),
      menu: [
        {
          title: "Copy the line number",
          run: ({ line }) => window.showInformationMessage(String(line + 1))
        }
      ]
    }))
});
