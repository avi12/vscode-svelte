<script lang="ts">
  import type { HTMLInputAttributes } from "svelte/elements";

  import "#components/base.css";
  import { TextFieldType } from "#components/options.ts";
  import Field from "./Field.svelte";

  interface Props extends Omit<HTMLInputAttributes, "type" | "value"> {
    label: string;
    value?: string;
    type?: TextFieldType;
    description?: string | undefined;
    error?: string | undefined;
  }

  let { label, value = $bindable(""), type = TextFieldType.TEXT, description, error, ...rest }: Props = $props();
</script>

<Field {description} {error} {label}>
  {#snippet control(attributes)}
    <input
      {...rest}
      {...attributes}
      class={["vscode-svelte-control", "vscode-svelte-input", rest.class]}
      {type}
      bind:value
    />
  {/snippet}
</Field>
