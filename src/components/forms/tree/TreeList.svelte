<script generics="Value extends string" lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";

  import type { Option, OptionGroup } from "#components/options.ts";
  import OptionContent from "./OptionContent.svelte";

  interface Props extends HTMLAttributes<HTMLUListElement> {
    entries: readonly (Option<Value> | OptionGroup<Value>)[];
    value: Value | undefined;
    icon?: Snippet<[Option<Value>]> | undefined;
    isExpanded: (group: OptionGroup<Value>) => boolean;
    setExpanded: (change: {
      label: string;
      isOpen: boolean;
    }) => void;
    choose: (option: Option<Value>) => void;
  }

  const { entries, value, icon, isExpanded, setExpanded, choose, ...rest }: Props = $props();
</script>

<!-- A flat tree: each item is one line, which `aria-level`, `aria-posinset` and `aria-setsize` place in its group -->
{#snippet group({ heading, position, size }: { heading: OptionGroup<Value>; position: number; size: number })}
  {@const isOpen = isExpanded(heading)}
  <li role="none">
    <button
      class="row title"
      aria-expanded={isOpen}
      aria-level="1"
      aria-posinset={position}
      aria-selected="false"
      aria-setsize={size}
      data-group={heading.label}
      data-text={heading.label}
      onclick={() => setExpanded({ label: heading.label, isOpen: !isOpen })}
      role="treeitem"
      tabindex="-1"
      type="button"
    >
      <span class={["twistie", { open: isOpen }]} aria-hidden="true"></span>
      {heading.label}
    </button>
  </li>
  {#if isOpen}
    {#each heading.options as option, index (option.value)}
      {@render choice({ option, position: index + 1, size: heading.options.length, parent: heading.label })}
    {/each}
  {/if}
{/snippet}

<!-- A choice that cannot be taken stays focusable, so it is `aria-disabled` rather than `disabled` -->
{#snippet choice({ option, position, size, parent }: { option: Option<Value>; position: number; size: number; parent?: string })}
  <li role="none">
    <button
      class={["row", "choice", { heading: parent === undefined && !option.isRow }]}
      aria-disabled={option.disabled}
      aria-level={parent === undefined ? 1 : 2}
      aria-posinset={position}
      aria-selected={option.value === value}
      aria-setsize={size}
      data-parent={parent}
      data-text={option.label}
      onclick={() => choose(option)}
      role="treeitem"
      tabindex="-1"
      type="button"
    >
      <span class="check" aria-hidden="true">&#x2713;</span>
      <OptionContent {icon} {option} />
    </button>
  </li>
{/snippet}

<ul {...rest} role="tree">
  {#each entries as entry, index ("options" in entry ? `group ${entry.label}` : entry.value)}
    {#if "options" in entry}
      {@render group({ heading: entry, position: index + 1, size: entries.length })}
    {:else}
      {@render choice({ option: entry, position: index + 1, size: entries.length })}
    {/if}
  {/each}
</ul>

<style>
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  /* A button that reads as a line of the list */
  .row {
    display: flex;
    gap: 6px;
    justify-content: flex-start;
    align-items: center;
    box-sizing: border-box;
    width: 100%;
    min-height: 22px;
    margin: 0;
    padding-block: 0;
    padding-inline: 8px 20px;
    border: 0;
    border-radius: 0;
    scroll-margin-block-start: var(--vscode-svelte-tree-scroll-margin, 0);
    background: transparent;
    color: inherit;
    outline: none;
    font: inherit;
    letter-spacing: inherit;
    text-align: start;
    white-space: nowrap;
    cursor: pointer;
  }

  .title {
    font-weight: 600;
  }

  .twistie {
    flex: none;
    width: 5px;
    height: 5px;
    margin-inline: 2px 4px;
    border-block-end: 1px solid;
    border-inline-end: 1px solid;
    rotate: -45deg;

    &:dir(rtl) {
      rotate: 135deg;
    }

    &.open {
      rotate: 45deg;
    }
  }

  /* The chosen row is marked, not only coloured; the mark keeps its room on every row, so the names line up */
  .check {
    width: 1em;
    visibility: hidden;
  }

  .row[aria-disabled="true"] {
    opacity: var(--vscode-svelte-disabled-opacity, 0.4);
    cursor: default;
  }

  .row[aria-selected="true"] > .check {
    visibility: visible;
  }

  .row:hover {
    background: var(--vscode-menu-selectionBackground, var(--vscode-list-activeSelectionBackground));
    color: var(--vscode-menu-selectionForeground, var(--vscode-list-activeSelectionForeground));
    outline: 1px dashed var(--vscode-contrastActiveBorder, transparent);
    outline-offset: -1px;
  }

  .row:focus-visible {
    background: var(--vscode-menu-selectionBackground, var(--vscode-list-activeSelectionBackground));
    color: var(--vscode-menu-selectionForeground, var(--vscode-list-activeSelectionForeground));
    outline: 1px solid var(--vscode-contrastActiveBorder, var(--vscode-focusBorder));
    outline-offset: -1px;
  }

  .row:is(:hover, :focus-visible) :global(.detail) {
    color: inherit;
  }

  /* A choice in no group reads as a heading does, unless it is `isRow`: its icon where the twistie is, and the mark at the end */
  .choice.heading {
    font-weight: 600;

    :global(.icon) {
      justify-content: center;
      width: 11px;
    }

    .check {
      order: 1;
      margin-inline-start: auto;
    }

    :global(.text) {
      flex: none;
    }
  }

  @media (forced-colors: active) {
    .row:is(:hover, :focus-visible) {
      outline: 2px solid Highlight;
    }
  }
</style>
