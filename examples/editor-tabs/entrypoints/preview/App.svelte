<script lang="ts">
  import type { PaletteLink } from "@/components/mount-page.ts";
  import PaletteFrame from "@/components/PaletteFrame.svelte";
  import Swatch from "@/components/Swatch.svelte";

  interface Props {
    host: PaletteLink;
  }

  const { host }: Props = $props();
</script>

<PaletteFrame {host}>
  {#snippet children(colors)}
    <div class="tiles">
      {#each colors as color, index (index)}
        <figure>
          <Swatch color={color.value} />
          <figcaption>{color.name} <code>{color.value}</code></figcaption>
        </figure>
      {:else}
        <p>The palette is empty.</p>
      {/each}
    </div>
  {/snippet}
</PaletteFrame>

<style>
  .tiles {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
    gap: 16px;
  }

  figure {
    display: grid;
    grid-template-rows: 96px auto;
    gap: 6px;
    margin: 0;
  }
</style>
