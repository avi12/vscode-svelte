<script lang="ts">
  import type { HTMLInputAttributes } from "svelte/elements";

  import "#components/base.css";
  import { TextFieldType } from "#components/options.ts";
  import type { Labelled } from "#components/options.ts";
  import Field from "./Field.svelte";

  type Props = Omit<HTMLInputAttributes, "type" | "value" | "children"> & Labelled & {
    value?: string;
    type?: TextFieldType;
    description?: string | undefined;
    error?: string | undefined;
  };

  let { label, children, value = $bindable(""), type = TextFieldType.TEXT, description, error, ...rest }: Props = $props();
</script>

<Field {children} {description} {error} {label}>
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
