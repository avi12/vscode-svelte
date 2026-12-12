import { Uri } from "vscode";
import { defineEditorPreviews, type EditorPreview } from "vscode-svelte/entrypoint";

import { flagsOf } from "@/utils/document-flags.ts";
import { FLAG_VALUE, KNOWN_FLAGS } from "@/utils/flags.ts";

const VALUE_COLORS: ReadonlyMap<string, string> = new Map([
  [FLAG_VALUE.ON, "#3fb950"],
  [FLAG_VALUE.OFF, "#8b949e"]
]);
const KNOWN_ICON = Uri.parse(
  `data:image/svg+xml;utf8,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path fill="#58a6ff" d="M3 1h1v14H3zm2 1h9l-3 4 3 4H5z"/></svg>'
  )}`
);

// A flag icon before each known name, and before each value a square of its state, or a warning sign
export default defineEditorPreviews({
  selector: {
    language: "feature-flags"
  },
  find: document =>
    flagsOf(document).flatMap(({ name, value, nameRange, valueRange }) => {
      const color = VALUE_COLORS.get(value);
      const state: EditorPreview = {
        range: valueRange,
        ...(color ? { color } : { text: "⚠" })
      };
      const icon: EditorPreview = {
        range: nameRange,
        image: KNOWN_ICON
      };
      return KNOWN_FLAGS.has(name) ? [icon, state] : [state];
    })
});
