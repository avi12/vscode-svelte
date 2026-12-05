<script lang="ts">
  import { keep, keepCanvas, placeCanvas, renderLoop } from "vscode-svelte/page";

  import { MAXIMUM, SERIES } from "./data.ts";
  import { drawBars, easeBars } from "./draw.ts";
  import type { Bar } from "./draw.ts";

  const WIDTH = 320;
  const HEIGHT = 160;

  const canvas = keepCanvas("chart");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context = keep({
    key: "chart:2d",
    create: () => canvas.getContext("2d") 
  });
  // The bars outlive a swap, so an edited value animates from the height it had
  const bars = keep<Bar[]>({
    key: "chart:bars",
    create: () => [] 
  });
  bars.splice(
    0,
    bars.length,
    ...SERIES.map(({ label, value }) => ({
      label,
      value,
      shown: bars.find(bar => bar.label === label)?.shown ?? 0 
    }))
  );

  $effect(() => {
    if (!context) {
      return undefined;
    }

    return renderLoop({
      key: "chart",
      frame() {
        easeBars(bars);
        drawBars({
          context,
          bars,
          maximum: MAXIMUM 
        });
      }
    });
  });
</script>

<div class="stage" {@attach placeCanvas(canvas)}></div>

<style>
  .stage :global(canvas) {
    inline-size: min(100%, 320px);
    aspect-ratio: 2;
  }
</style>
