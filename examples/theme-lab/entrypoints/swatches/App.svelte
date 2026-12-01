<script lang="ts">
  import type { HostLink } from "vscode-svelte/page";

  import { MESSAGE } from "@/utils/messages.ts";
  import type { PageMessage } from "@/utils/protocol.ts";
  import Swatch from "./Swatch.svelte";
  import { SWATCH_GROUPS } from "./swatches.ts";
  import { ThemeStyle } from "./theme-style.ts";

  interface Props {
    host: HostLink<PageMessage, never>;
  }

  const { host }: Props = $props();

  const theme = new ThemeStyle();

  function editColor(colorId: string) {
    host.post({
      type: MESSAGE.EDIT_COLOR,
      colorId
    });
  }
</script>

<header>
  <h1>{theme.name || "Color theme"}</h1>
  <p>Select a swatch to edit its color in Theme Lab Dark. Save the file, and the theme, these swatches and the status bar follow.</p>
</header>

{#each SWATCH_GROUPS as group (group.title)}
  <section>
    <h2>{group.title}</h2>
    <ul>
      {#each group.colorIds as colorId (colorId)}
        <li><Swatch {colorId} onEdit={editColor} {theme} /></li>
      {/each}
    </ul>
  </section>
{/each}

<style>
  header {
    padding-block: 8px;
  }

  h1 {
    margin: 0;
    font-weight: 600;
    font-size: 1.2em;
  }

  p {
    margin-block: 4px 0;
    margin-inline: 0;
    color: var(--vscode-descriptionForeground);
  }

  h2 {
    margin-block: 12px 4px;
    margin-inline: 0;
    color: var(--vscode-descriptionForeground);
    font-weight: 600;
    font-size: 0.85em;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  ul {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
    gap: 2px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
</style>
