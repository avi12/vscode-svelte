<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLInputAttributes } from "svelte/elements";

  import "#components/base.css";

  interface Props extends Omit<HTMLInputAttributes, "checked" | "type" | "children"> {
    checked?: boolean;
    indeterminate?: boolean;
    /** The label. */
    children: Snippet;
  }

  let { checked = $bindable(false), indeterminate = $bindable(false), children, ...rest }: Props = $props();
</script>

<label class="vscode-svelte-choice">
  <input
    {...rest}
    class={["vscode-svelte-control", "vscode-svelte-toggle", rest.class]}
    type="checkbox"
    bind:checked
    bind:indeterminate
  />
  <span>{@render children()}</span>
</label>
