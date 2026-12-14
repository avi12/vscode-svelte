import type { SurroundComponent } from "vscode-svelte/entrypoints";

/** The components a selection can be surrounded with; the ones with `importFrom` also get their import. */
export const COMPONENTS: readonly SurroundComponent[] = [
  "div",
  {
    name: "Card",
    attributes: 'variant="outlined"',
    importFrom: "./Card.svelte",
    isDefaultImport: true
  },
  {
    name: "Stack",
    label: "Surround with a vertical Stack",
    importFrom: "ui-kit"
  }
];
