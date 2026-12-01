<script generics="Value extends string" lang="ts">
  import type { HTMLSelectAttributes } from "svelte/elements";

  import "#components/base.css";
  import type { Option } from "#components/options.ts";
  import Field from "./Field.svelte";

  interface Props extends Omit<HTMLSelectAttributes, "value"> {
    label: string;
    options: readonly Option<Value>[];
    value?: Value | undefined;
    description?: string | undefined;
    error?: string | undefined;
  }

  let { label, options, value = $bindable(), description, error, ...rest }: Props = $props();
</script>

<Field {description} {error} {label}>
  {#snippet control(attributes)}
    <select {...rest} {...attributes} class={["vscode-svelte-control", "vscode-svelte-input", rest.class]} bind:value>
      {#each options as option (option.value)}
        <option disabled={option.disabled} value={option.value}>{option.label}</option>
      {/each}
    </select>
  {/snippet}
</Field>

<style>
  select {
    border-color: var(--vscode-dropdown-border, var(--vscode-contrastBorder, transparent));
    background: var(--vscode-dropdown-background);
    color: var(--vscode-dropdown-foreground);
  }
</style>
