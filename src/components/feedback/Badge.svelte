<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";

  interface Props extends HTMLAttributes<HTMLSpanElement> {
    children: Snippet;
  }

  const { children, ...rest }: Props = $props();
</script>

<span {...rest} class={["badge", rest.class]}>{@render children()}</span>

<style>
  @layer vscode-svelte {
    .badge {
      display: inline-block;
      min-width: 1.6em;
      padding: 1px 5px;
      border: 1px solid var(--vscode-contrastBorder, transparent);
      border-radius: 1em;
      background: var(--vscode-badge-background);
      color: var(--vscode-badge-foreground);
      font-family: var(--vscode-font-family);
      font-size: 11px;
      line-height: 1.4;
      text-align: center;
    }
  }
</style>
