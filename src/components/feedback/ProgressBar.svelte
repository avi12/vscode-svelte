<script lang="ts">
  import type { HTMLProgressAttributes } from "svelte/elements";

  interface Props extends Omit<HTMLProgressAttributes, "value"> {
    /** What progresses, for assistive technology. */
    label: string;
    /** From 0 to `max`; omit while the amount of work is unknown. */
    value?: number | undefined;
    max?: number;
  }

  const { label, value, max = 100, class: className, style, ...rest }: Props = $props();
</script>

<!-- Without a `value` attribute a progress element is indeterminate -->
<span {style} class={["track", { indeterminate: value === undefined }, className]}>
  <progress {...rest} aria-label={label} {max} {...value === undefined ? {} : { value }}></progress>
</span>

<style>
  @layer vscode-svelte {
    @keyframes slide {
      from {
        translate: -100%;
      }

      to {
        translate: 340%;
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .indeterminate::after {
        width: 100%;
        opacity: 0.5;
        animation: none;
      }
    }

    @media (forced-colors: active) {
      progress::-webkit-progress-value {
        background: Highlight;
      }

      .indeterminate::after {
        background: Highlight;
      }
    }

    .track {
      position: relative;
      display: block;
      overflow: hidden;
      height: 2px;
    }

    progress {
      appearance: none;
      display: block;
      width: 100%;
      height: 100%;
      border: 0;
      background: transparent;
    }

    progress::-webkit-progress-bar {
      background: transparent;
    }

    progress::-webkit-progress-value {
      background: var(--vscode-progressBar-background);
    }

    .indeterminate::after {
      content: "";
      position: absolute;
      inset-block: 0;
      inset-inline-start: 0;
      width: 30%;
      background: var(--vscode-progressBar-background);
      animation: slide 2000ms linear infinite;
    }
  }
</style>
