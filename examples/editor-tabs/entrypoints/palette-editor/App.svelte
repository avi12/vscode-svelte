<script lang="ts">
  import type { PaletteLink } from "@/components/mount-page.ts";
  import PaletteFrame from "@/components/PaletteFrame.svelte";
  import Swatch from "@/components/Swatch.svelte";
  import { MAX_NAME_LENGTH, MESSAGE } from "@/utils/messages.ts";
  import type { Colors } from "@/utils/protocol.ts";

  interface Props {
    host: PaletteLink;
  }

  const { host }: Props = $props();

  /** The color an added entry starts with. */
  const newColor = {
    name: "New color",
    value: "#808080"
  } satisfies Colors[number];

  interface Replacement {
    colors: Colors;
    index: number;
    change: Partial<Colors[number]>;
  }

  /** The page writes only through the host: the new colors come back from the document. */
  function setColors(colors: Colors) {
    host.post({
      type: MESSAGE.SET_COLORS,
      colors
    });
  }

  function replace({ colors, index, change }: Replacement) {
    setColors(colors.map((color, position) => (position === index ? Object.assign({}, color, change) : color)));
  }
</script>

<PaletteFrame {host}>
  {#snippet children(colors)}
    <ul>
      {#each colors as color, index (index)}
        <li>
          <Swatch color={color.value} />
          <input
            aria-label="Value of {color.name}"
            onchange={event =>
              replace({
                colors,
                index,
                change: {
                  value: event.currentTarget.value
                }
              })}
            type="color"
            value={color.value}
          />
          <input
            class="name"
            aria-label="Name of color {index + 1}"
            maxlength={MAX_NAME_LENGTH}
            onchange={event =>
              replace({
                colors,
                index,
                change: {
                  name: event.currentTarget.value
                }
              })}
            type="text"
            value={color.name}
          />
          <button onclick={() => setColors(colors.toSpliced(index, 1))}>Remove</button>
        </li>
      {/each}
    </ul>
    <button class="add" onclick={() => setColors([...colors, newColor])}>Add color</button>
  {/snippet}
</PaletteFrame>

<style>
  ul {
    display: grid;
    gap: 8px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li {
    display: grid;
    grid-template-columns: 64px auto minmax(0, 32ch) auto;
    gap: 8px;
    justify-content: start;
    align-items: center;
  }

  .name {
    padding: 4px 6px;
    border: 1px solid var(--vscode-input-border, transparent);
    border-radius: 2px;
    background: var(--vscode-input-background);
    color: var(--vscode-input-foreground);
    font: inherit;
  }

  button {
    padding: 4px 12px;
    border: 1px solid var(--vscode-button-border, transparent);
    border-radius: 2px;
    background: var(--vscode-button-secondaryBackground);
    color: var(--vscode-button-secondaryForeground);
    font: inherit;
    cursor: pointer;
  }

  button:hover {
    background: var(--vscode-button-secondaryHoverBackground);
  }

  input:focus-visible,
  button:focus-visible {
    outline: 1px solid var(--vscode-focusBorder);
    outline-offset: 1px;
  }

  .add {
    justify-self: start;
    background: var(--vscode-button-background);
    color: var(--vscode-button-foreground);
  }

  .add:hover {
    background: var(--vscode-button-hoverBackground);
  }
</style>
