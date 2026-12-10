<script generics="Value extends string" lang="ts">
  import type { Snippet } from "svelte";

  import type { Option } from "#components/options.ts";

  interface Props {
    option: Option<Value>;
    /** Drawn before the label; decoration, not read out. */
    icon?: Snippet<[Option<Value>]> | undefined;
  }

  const { option, icon }: Props = $props();
</script>

{#if icon}
  <span class="icon" aria-hidden="true">{@render icon(option)}</span>
{/if}
<span class="text">
  {option.label}
  {#if option.detail}
    <span class="detail">{option.detail}</span>
  {/if}
</span>

<style>
  .text {
    flex: 1;
    overflow: hidden;
    min-width: 0;
    text-align: start;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .icon {
    display: inline-flex;
  }

  .detail {
    color: var(--vscode-descriptionForeground);
    font-weight: 400;
  }
</style>
