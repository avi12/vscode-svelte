<script lang="ts">
  import { cssVariableOf } from "./swatches.ts";
  import type { ThemeStyle } from "./theme-style.ts";

  interface Props {
    /** A workbench color id, such as `editor.background`. */
    colorId: string;
    theme: ThemeStyle;
    onEdit: (colorId: string) => void;
  }

  const { colorId, theme, onEdit }: Props = $props();

  const variable = $derived(cssVariableOf(colorId));
</script>

<button class="swatch" onclick={() => onEdit(colorId)} title="Edit {colorId} in the theme file">
  <!-- Filled by CSS, so the chip follows the theme without a read; the value below is read on each change -->
  <span style:background-color="var({variable})" class="chip"></span>
  <span class="name">{colorId}</span>
  <code class="value">{theme.colorOf(variable) || "unset"}</code>
</button>

<style>
  .swatch {
    display: grid;
    grid-template-columns: auto 1fr;
    align-items: center;
    width: 100%;
    padding: 4px 6px;
    border: 1px solid transparent;
    border-radius: 2px;
    background: none;
    color: var(--vscode-foreground);
    font: inherit;
    text-align: start;
    cursor: pointer;
    column-gap: 8px;
  }

  .swatch:hover {
    background: var(--vscode-list-hoverBackground);
  }

  .swatch:focus-visible {
    outline: 1px solid var(--vscode-focusBorder);
    outline-offset: -1px;
  }

  .chip {
    grid-row: span 2;
    width: 28px;
    border: 1px solid var(--vscode-widget-border, var(--vscode-contrastBorder, transparent));
    border-radius: 2px;
    aspect-ratio: 1;
  }

  .name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .value {
    color: var(--vscode-descriptionForeground);
    font-family: var(--vscode-editor-font-family);
    font-size: 0.9em;
  }
</style>
