<script generics="Value extends string" lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLFieldsetAttributes } from "svelte/elements";

  import "#components/base.css";
  import type { Labelled, Option } from "#components/options.ts";

  type Props = Omit<HTMLFieldsetAttributes, "children"> & Labelled & {
    options: readonly Option<Value>[];
    value?: Value | undefined;
    /** Draws an option's content, in place of its `label`. */
    option?: Snippet<[Option<Value>]> | undefined;
  };

  let { label, children, options, option: content, value = $bindable(), ...rest }: Props = $props();

  const name = $props.id();
</script>

<fieldset {...rest}>
  <legend>{#if children}
    {@render children()}{:else}{label}{/if}</legend>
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
      <span>{#if content}
        {@render content(option)}{:else}{option.label}{/if}</span>
    </label>
  {/each}
</fieldset>

<style>
  @layer vscode-svelte {
    fieldset {
      display: grid;
      gap: 6px;
      margin: 0;
      padding: 0;
      border: 0;
      color: var(--vscode-foreground);
      font-family: var(--vscode-font-family);
      font-size: var(--vscode-font-size);
    }

    /* The group's font is the options', so styling the group styles them */
    fieldset label {
      font: inherit;
    }

    legend {
      margin-block-end: 6px;
      padding: 0;
      font-weight: 600;
    }
  }
</style>
