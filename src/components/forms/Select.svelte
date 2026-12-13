<script generics="Value extends string" lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLSelectAttributes } from "svelte/elements";

  import "#components/base.css";
  import "#components/forms/dropdown.css";
  import type { Labelled, Option, OptionGroup } from "#components/options.ts";
  import Field from "./Field.svelte";

  type Props = Omit<HTMLSelectAttributes, "value" | "children"> & Labelled & {
    /** Keeps the label for assistive technology only. */
    hideLabel?: boolean | undefined;
    /** Choices, alone or in named groups. */
    options: readonly (Option<Value> | OptionGroup<Value>)[];
    value?: Value | undefined;
    description?: string | undefined;
    error?: string | undefined;
    /** Drawn before a choice's label, in the list and in the closed control; decoration, not read out. */
    icon?: Snippet<[Option<Value>]> | undefined;
  };

  let { label, children, hideLabel, options, value = $bindable(), description, error, icon, ...rest }: Props = $props();
</script>

{#snippet choice(option: Option<Value>)}
  <option disabled={option.disabled} value={option.value}>
    {#if icon}
      <span class="icon" aria-hidden="true">{@render icon(option)}</span>
    {/if}
    <span>{option.label}</span>
  </option>
{/snippet}

<Field {children} {description} {error} {hideLabel} {label}>
  {#snippet control(attributes)}
    <select {...rest} {...attributes} class={["vscode-svelte-control", "vscode-svelte-input", "vscode-svelte-dropdown", rest.class]} bind:value>
      <button aria-label={label}>
        <selectedcontent></selectedcontent>
      </button>
      {#each options as entry ("options" in entry ? `group ${entry.label}` : entry.value)}
        {#if "options" in entry}
          <optgroup label={entry.label}>
            <legend>{entry.label}</legend>
            {#each entry.options as option (option.value)}
              {@render choice(option)}
            {/each}
          </optgroup>
        {:else}
          {@render choice(entry)}
        {/if}
      {/each}
    </select>
  {/snippet}
</Field>

<style>
  @layer vscode-svelte {
    /* VS Code's own look of the list, where the browser lets a page draw it; elsewhere the system's list stays */
    @supports (appearance: base-select) {
      @media (forced-colors: active) {
        option:is(:hover, :focus-visible) {
          outline: 2px solid Highlight;
        }
      }

      @media (prefers-reduced-motion: reduce) {
        select,
        select::picker(select),
        select::picker-icon {
          transition: none;
        }
      }

      select,
      select::picker(select) {
        appearance: base-select;
      }

      /* As wide as the closed control or its widest row, whichever is more, so no row is cut off */
      select::picker(select) {
        min-inline-size: anchor-size(self-inline);
        inline-size: max-content;
      }

      select {
        display: inline-flex;
        gap: 6px;
        justify-content: space-between;
        align-items: center;
        min-height: 0;
        padding-block: 0;
        padding-inline: 6px;
        white-space: nowrap;
      }

      /* A chevron */
      select::picker-icon {
        content: "";
        flex: none;
        width: 5px;
        height: 5px;
        margin-block-end: 3px;
        margin-inline-end: 2px;
        border-block-end: 1px solid;
        border-inline-end: 1px solid;
        rotate: 45deg;
      }

      optgroup {
        background: transparent;
      }

      optgroup + optgroup {
        margin-block-start: 4px;
        padding-block-start: 4px;
        border-block-start: 1px solid var(--vscode-menu-separatorBackground, var(--vscode-widget-border, transparent));
      }

      legend {
        min-height: 22px;
        padding-inline: 8px;
        color: var(--vscode-descriptionForeground);
        font-weight: 600;
        line-height: 22px;
        white-space: nowrap;
      }

      option {
        display: flex;
        gap: 6px;
        align-items: center;
        min-height: 22px;
        padding-block: 0;
        padding-inline: 8px 20px;
        background: transparent;
        white-space: nowrap;
        cursor: pointer;
      }

      /* The outline is what high contrast themes show, their rows sharing one background */
      option:is(:hover, :focus-visible) {
        background: var(--vscode-menu-selectionBackground, var(--vscode-list-activeSelectionBackground));
        color: var(--vscode-menu-selectionForeground, var(--vscode-list-activeSelectionForeground));
        outline: 1px dashed var(--vscode-contrastActiveBorder, transparent);
        outline-offset: -1px;
      }

      option:focus-visible {
        outline-style: solid;
        outline-color: var(--vscode-contrastActiveBorder, var(--vscode-focusBorder));
      }

      /* The chosen row is marked, not only coloured; the mark keeps its room on every row, so the names line up */
      option::checkmark {
        content: "\2713";
        width: 1em;
        visibility: hidden;
      }

      option:checked::checkmark {
        visibility: visible;
      }
    }

    option,
    optgroup {
      background: var(--vscode-dropdown-listBackground, var(--vscode-dropdown-background));
      color: var(--vscode-dropdown-foreground);
    }

    .icon {
      display: inline-flex;
    }
  }

  /* The parts inside the control, which are not the app's to reset */
  @supports (appearance: base-select) {
    /* The button only holds what is chosen: the select is what looks like a control */
    button {
      overflow: hidden;
      min-width: 0;
      margin: 0;
      padding: 0;
      border: 0;
      background: none;
      color: inherit;
      font: inherit;
    }

    selectedcontent {
      display: flex;
      gap: 6px;
      align-items: center;
      min-width: 0;
    }

    /* A narrow control cuts the chosen label with an ellipsis, which `tooltip` looks for */
    selectedcontent > :global(span:last-child) {
      overflow: hidden;
      min-width: 0;
      text-overflow: ellipsis;
    }
  }
</style>
