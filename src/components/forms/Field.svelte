<script lang="ts">
  import type { Snippet } from "svelte";

  import "#components/base.css";

  interface Props {
    label?: string | undefined;
    /** The label's content, in place of `label`. */
    children?: Snippet | undefined;
    /** Keeps the label for assistive technology only. */
    hideLabel?: boolean | undefined;
    description?: string | undefined;
    /** A validation message; it marks the control as invalid. */
    error?: string | undefined;
    /** The control, given the attributes that tie it to the label and the messages. */
    control: Snippet<[{
      id: string;
      "aria-describedby": string | undefined;
      "aria-invalid": boolean 
    }]>;
  }

  const { label, children, hideLabel, description, error, control }: Props = $props();

  const id = $props.id();
  const messageIds = {
    description: `${id}-description`,
    error: `${id}-error` 
  };
  const describedBy = $derived([description && messageIds.description, error && messageIds.error].filter(Boolean).join(" "));
</script>

<div class="field">
  <label class={{ "vscode-svelte-visually-hidden": hideLabel }} for={id}>{#if children}
    {@render children()}{:else}{label}{/if}</label>
  {#if description}
    <span id={messageIds.description} class="description">{description}</span>
  {/if}
  {@render control({ id, "aria-describedby": describedBy || undefined, "aria-invalid": Boolean(error) })}
  {#if error}
    <span id={messageIds.error} class="error" role="alert">{error}</span>
  {/if}
</div>

<style>
  @layer vscode-svelte {
    .field {
      position: relative;
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 4px;
      min-width: 0;
      color: var(--vscode-foreground);
      font-family: var(--vscode-font-family);
      font-size: var(--vscode-font-size);
    }

    label {
      font-weight: 600;
    }

    .description {
      color: var(--vscode-descriptionForeground);
    }

    .error {
      padding: 3px 6px;
      border: 1px solid var(--vscode-inputValidation-errorBorder);
      background: var(--vscode-inputValidation-errorBackground);
      color: var(--vscode-inputValidation-errorForeground, var(--vscode-foreground));
    }
  }
</style>
