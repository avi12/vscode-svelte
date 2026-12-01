<script generics="Value extends string" lang="ts">
  import type { HTMLFieldsetAttributes } from "svelte/elements";

  import "#components/base.css";
  import type { Option } from "#components/options.ts";

  interface Props extends HTMLFieldsetAttributes {
    label: string;
    options: readonly Option<Value>[];
    value?: Value | undefined;
  }

  let { label, options, value = $bindable(), ...rest }: Props = $props();

  const name = $props.id();
</script>

<fieldset {...rest}>
  <legend>{label}</legend>
  {#each options as option (option.value)}
    <label class="vscode-svelte-choice">
      <input
        {name}
        class="vscode-svelte-control vscode-svelte-toggle"
        disabled={option.disabled}
        type="radio"
        value={option.value}
        bind:group={value}
      />
      <span>{option.label}</span>
    </label>
  {/each}
</fieldset>

<style>
  fieldset {
    display: grid;
    gap: 6px;
    margin: 0;
    padding: 0;
    border: 0;
  }

  legend {
    margin-block-end: 6px;
    padding: 0;
    color: var(--vscode-foreground);
    font-family: var(--vscode-font-family);
    font-weight: 600;
    font-size: var(--vscode-font-size);
  }
</style>
