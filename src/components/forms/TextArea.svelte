<script lang="ts">
  import type { HTMLTextareaAttributes } from "svelte/elements";

  import "#components/base.css";
  import type { Labelled } from "#components/options.ts";
  import Field from "./Field.svelte";

  type Props = Omit<HTMLTextareaAttributes, "value" | "children"> & Labelled & {
    /** Keeps the label for assistive technology only. */
    hideLabel?: boolean;
    value?: string;
    /** The `textarea` itself, such as to focus it. */
    element?: HTMLTextAreaElement | undefined;
    /** Grows with its text, from `rows` (1 unless set), without a resize handle. */
    autoGrow?: boolean;
    description?: string | undefined;
    error?: string | undefined;
  };

  const DEFAULT_ROWS = 3;

  let {
    label,
    children,
    hideLabel,
    value = $bindable(""),
    element = $bindable(),
    autoGrow = false,
    description,
    error,
    rows,
    ...rest
  }: Props = $props();
</script>

<Field {children} {description} {error} {hideLabel} {label}>
  {#snippet control(attributes)}
    <textarea
      bind:this={element}
      {...rest}
      {...attributes}
      class={["vscode-svelte-control", "vscode-svelte-input", { "auto-grow": autoGrow }, rest.class]}
      rows={rows ?? (autoGrow ? 1 : DEFAULT_ROWS)}
      bind:value
    ></textarea>
  {/snippet}
</Field>

<style>
  @layer vscode-svelte {
    textarea {
      resize: vertical;
    }

    .auto-grow {
      resize: none;
      field-sizing: content;
    }
  }
</style>
