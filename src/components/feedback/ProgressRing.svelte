<script lang="ts">
  import type { SVGAttributes } from "svelte/elements";

  interface Props extends SVGAttributes<SVGSVGElement> {
    /** What progresses, for assistive technology. */
    label: string;
  }

  const { label, ...rest }: Props = $props();
</script>

<svg {...rest} class={["ring", rest.class]} aria-label={label} role="progressbar" viewBox="0 0 16 16">
  <circle class="track" cx="8" cy="8" r="6" />
  <circle class="arc" cx="8" cy="8" pathLength="100" r="6" />
</svg>

<style>
  @layer vscode-svelte {
    @keyframes spin {
      to {
        rotate: 360deg;
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .ring {
        animation: none;
      }
    }

    @media (forced-colors: active) {
      .arc {
        stroke: CanvasText;
      }
    }

    .ring {
      flex: none;
      width: var(--vscode-svelte-progress-ring-size, 16px);
      height: var(--vscode-svelte-progress-ring-size, 16px);
      animation: spin var(--vscode-svelte-progress-ring-duration, 1500ms) linear infinite;
    }

    circle {
      fill: none;
      stroke-width: var(--vscode-svelte-progress-ring-width, 2px);
      r: var(--vscode-svelte-progress-ring-radius, 6px);
    }

    .track {
      stroke: var(--vscode-svelte-progress-ring-track, transparent);
    }

    .arc {
      stroke: var(--vscode-svelte-progress-ring-color, var(--vscode-progressBar-background));
      stroke-dasharray: var(--vscode-svelte-progress-ring-dasharray, 64 36);
      stroke-dashoffset: var(--vscode-svelte-progress-ring-dashoffset, 0);
      stroke-linecap: var(--vscode-svelte-progress-ring-linecap, round);
    }
  }
</style>
