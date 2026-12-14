import { defineColors } from "vscode-svelte/entrypoints";

import { hexColors } from "@/utils/scan.ts";

// A square before each `#rrggbb`; the picker writes the colour back in upper case
export default defineColors({
  languages: ["markdown"],
  run: document => hexColors(document.getText()),
  present: ({ color }) => color.toUpperCase()
});
