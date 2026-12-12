<script lang="ts">
  import type { HTMLAttributes } from "svelte/elements";

  const props: HTMLAttributes<HTMLHRElement> = $props();
</script>

<hr {...props} class={["divider", props.class]} />

<style>
  @layer vscode-svelte {
    .divider {
      margin: var(--vscode-svelte-divider-margin, 8px 0);
      border: 0;
      border-block-start:
        var(--vscode-svelte-divider-width, 1px) solid
        var(
          --vscode-svelte-divider-color,
          var(--vscode-widget-border, var(--vscode-contrastBorder, rgb(128 128 128 / 0.35)))
        );
    }
  }
</style>
