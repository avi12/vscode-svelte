<script generics="Value extends string" lang="ts">
  import { tick } from "svelte";
  import type { Snippet } from "svelte";
  import type { HTMLButtonAttributes } from "svelte/elements";

  import "#components/base.css";
  import "#components/forms/dropdown.css";
  import { filterOptions } from "#components/forms/tree-filter.ts";
  import { createTreeKeys, currentRow, focusRow, setTabStop } from "#components/forms/tree/tree-keys.ts";
  import type { Option, OptionGroup } from "#components/options.ts";
  import OptionContent from "./tree/OptionContent.svelte";
  import TreeList from "./tree/TreeList.svelte";

  interface Props extends Omit<HTMLButtonAttributes, "value" | "onselect"> {
    label: string;
    /** Choices, alone or in named groups, which open and close; the list opens with the value's group alone open. */
    options: readonly (Option<Value> | OptionGroup<Value>)[];
    value?: Value | undefined;
    /** Drawn before a choice's label, in the list and in the closed control; decoration, not read out. */
    icon?: Snippet<[Option<Value>]> | undefined;
    onselect?: ((value: Value) => void) | undefined;
    /** Adds a box that narrows the list: its hint, and what shows when nothing matches. */
    search?: {
      placeholder: string;
      empty: string 
    } | undefined;
  }

  let { label, options, value = $bindable(), icon, onselect, search, ...rest }: Props = $props();

  const id = $props.id();
  const chosen = $derived(
    options.flatMap(entry => ("options" in entry ? entry.options : [entry])).find(option => option.value === value)
  );
  /** The groups opened or closed since the list opened, by label. */
  let toggled = $state<Record<string, boolean>>({});
  let isListOpen = $state(false);
  let trigger = $state<HTMLButtonElement>();
  let list = $state<HTMLElement>();
  let query = $state("");
  let searchBox = $state<HTMLInputElement>();
  const shown = $derived(
    filterOptions({
      options,
      query
    })
  );
  const handleKey = createTreeKeys();

  function isExpanded(group: OptionGroup<Value>) {
    // A search shows what it found, so its groups start open
    return toggled[group.label] ?? (query !== "" || group.options.some(option => option.value === value));
  }

  function setExpanded({ label: group, isOpen }: { label: string; isOpen: boolean }) {
    toggled = {
      ...toggled,
      [group]: isOpen
    };
  }

  async function opened(event: ToggleEvent) {
    isListOpen = event.newState === "open";

    if (!isListOpen) {
      return;
    }

    toggled = {};
    query = "";
    await tick();
    const row = currentRow(list);
    if (!searchBox) {
      focusRow({
        list,
        row
      });
      return;
    }

    if (row) {
      row.tabIndex = 0;
      row.scrollIntoView({ block: "nearest" });
    }

    searchBox.focus({ preventScroll: true });
  }

  async function searched() {
    toggled = {};
    await tick();
    setTabStop({
      list,
      row: currentRow(list)
    });
  }

  /** Down goes into the list, and Enter takes the first choice found. */
  function leaveSearch(event: KeyboardEvent) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      focusRow({
        list,
        row: currentRow(list)
      });
      return;
    }

    if (event.key === "Enter") {
      event.preventDefault();
      list?.querySelector<HTMLElement>(".choice")?.click();
    }
  }

  function close() {
    list?.hidePopover();
    trigger?.focus();
  }

  function choose(option: Option<Value>) {
    if (option.disabled) {
      return;
    }

    if (!option.isAction) {
      value = option.value;
    }

    onselect?.(option.value);
    close();
  }

  function openWithArrows(event: KeyboardEvent) {
    const isArrow = event.key === "ArrowDown" || event.key === "ArrowUp";
    if (isArrow) {
      event.preventDefault();
      // Names the control as the list's anchor, as a click does through `popovertarget`
      list?.showPopover(
        trigger && {
          source: trigger
        }
      );
    }
  }

  function move(event: KeyboardEvent) {
    handleKey({
      event,
      tree: {
        list,
        searchBox,
        setExpanded,
        close
      }
    });
  }
</script>

<button
  bind:this={trigger}
  aria-controls="{id}-list"
  aria-expanded={isListOpen}
  aria-haspopup="tree"
  aria-label={chosen ? [`${label}: ${chosen.label}`, chosen.detail].filter(Boolean).join(" ") : label}
  onkeydown={openWithArrows}
  popovertarget="{id}-list"
  type="button"
  {...rest}
  class={["vscode-svelte-control", "vscode-svelte-input", "vscode-svelte-dropdown", "trigger", rest.class]}
>
  {#if chosen}
    <OptionContent {icon} option={chosen} />
  {:else}
    <span class="text">{label}</span>
  {/if}
  <span class="chevron" aria-hidden="true"></span>
</button>

<div bind:this={list} id="{id}-list" class="list vscode-svelte-list" ontoggle={opened} popover="auto">
  {#if isListOpen}
    {#if search}
      <search class="search">
        <svg class="magnifier" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.2" viewBox="0 0 16 16">
          <circle cx="6.5" cy="6.5" r="4.5" />
          <path d="m10 10 4 4" />
        </svg>
        <input
          bind:this={searchBox}
          class={["vscode-svelte-control", "vscode-svelte-input"]}
          aria-controls="{id}-tree"
          aria-label={search.placeholder}
          oninput={searched}
          onkeydown={leaveSearch}
          placeholder={search.placeholder}
          type="search"
          bind:value={query}
        />
      </search>
      <output>
        {#if shown.length === 0}
          <span class="empty">{search.empty}</span>
        {/if}
      </output>
    {/if}
    <TreeList
      id="{id}-tree"
      aria-label={label}
      {choose}
      entries={shown}
      {icon}
      {isExpanded}
      onkeydown={move}
      {setExpanded}
      {value}
    />
  {/if}
</div>

<style>
  @layer vscode-svelte {
    .trigger {
      display: inline-flex;
      gap: 6px;
      align-items: center;
    }

    .text {
      flex: 1;
      overflow: hidden;
      min-width: 0;
      text-align: start;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .chevron {
      flex: none;
      width: 5px;
      height: 5px;
      margin-block-end: 3px;
      margin-inline-end: 2px;
      border-block-end: 1px solid;
      border-inline-end: 1px solid;
      rotate: 45deg;
    }

    /* Anchored to the button that opens it, which `popovertarget` names */
    .list {
      position: fixed;
      font-family: var(--vscode-svelte-font-family, var(--vscode-font-family));
      font-size: var(--vscode-svelte-font-size, var(--vscode-font-size));
      position-anchor: auto;
    }

    /* Stays in view while the list scrolls under it; the offsets cover the list's own padding */
    .search {
      position: sticky;
      inset-block-start: -4px;
      z-index: 1;
      margin-block-start: -4px;
      padding: 4px;
      background: var(--vscode-dropdown-listBackground, var(--vscode-dropdown-background));
    }

    .magnifier {
      position: absolute;
      inset-block: 0;
      inset-inline-start: 11px;
      width: 14px;
      height: 14px;
      margin-block: auto;
      color: var(--vscode-input-placeholderForeground);
      pointer-events: none;
    }

    .search input {
      padding-inline-start: 25px;
    }

    output {
      display: block;
    }

    .empty {
      display: block;
      padding-block: 2px;
      padding-inline: 8px;
      color: var(--vscode-descriptionForeground);
    }

    /* A row scrolled to stops below the search box, not under it */
    .search ~ :global(ul) {
      --vscode-svelte-tree-scroll-margin: 36px;
    }
  }
</style>
