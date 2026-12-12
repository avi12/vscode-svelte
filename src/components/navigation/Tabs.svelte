<script generics="TabId extends string" lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";

  import "#components/base.css";
  import Badge from "#components/feedback/Badge.svelte";
  import type { TabItem } from "#components/options.ts";

  interface Props extends Omit<HTMLAttributes<HTMLDivElement>, "children"> {
    /** What the tabs switch between, for assistive technology. */
    label: string;
    tabs: readonly TabItem<TabId>[];
    selected?: TabId | undefined;
    /** Draws a tab's content, in place of its `label`. */
    tab?: Snippet<[TabItem<TabId>]> | undefined;
    /** The selected tab's content. */
    panel: Snippet<[TabId]>;
  }

  let { label, tabs, selected = $bindable(), tab: content, panel, class: className, ...rest }: Props = $props();

  const id = $props.id();
  const current = $derived(tabs.find(tab => tab.id === selected) ?? tabs[0]);

  /** Arrow keys, Home and End move the selection and the focus, as in a tab list of the ARIA practices. */
  function move(event: KeyboardEvent & { currentTarget: HTMLElement }) {
    const index = tabs.findIndex(tab => tab.id === current?.id);
    const isRightToLeft = getComputedStyle(event.currentTarget).direction === "rtl";
    const forward = isRightToLeft ? -1 : 1;
    const targets: Record<string, number> = {
      ArrowRight: index + forward,
      ArrowLeft: index - forward,
      Home: 0,
      End: tabs.length - 1
    };
    const target = targets[event.key];
    if (target === undefined) {
      return;
    }

    event.preventDefault();
    const next = (target + tabs.length) % tabs.length;
    selected = tabs[next]?.id;
    event.currentTarget.parentElement?.querySelectorAll("button")[next]?.focus();
  }
</script>

<div {...rest} class={["list", className]} aria-label={label} role="tablist">
  {#each tabs as tab (tab.id)}
    {@const isSelected = tab.id === current?.id}
    <button
      id="{id}-tab-{tab.id}"
      class="vscode-svelte-control"
      aria-controls={isSelected ? `${id}-panel` : undefined}
      aria-selected={isSelected}
      onclick={() => (selected = tab.id)}
      onkeydown={move}
      role="tab"
      tabindex={isSelected ? 0 : -1}
      type="button"
    >
      {#if content}
        {@render content(tab)}{:else}{tab.label}{/if}
      {#if tab.badge !== undefined}
        <Badge>{tab.badge}</Badge>
      {/if}
    </button>
  {/each}
</div>
{#if current}
  <div id="{id}-panel" class="panel" aria-labelledby="{id}-tab-{current.id}" role="tabpanel">
    {@render panel(current.id)}
  </div>
{/if}

<style>
  @layer vscode-svelte {
    @media (forced-colors: active) {
      [aria-selected="true"] {
        border-block-end: 2px solid Highlight;
      }
    }

    .list {
      display: flex;
      flex-wrap: wrap;
      gap: 16px;
      border-block-end: 1px solid var(--vscode-panel-border, transparent);
      font-family: var(--vscode-svelte-font-family, var(--vscode-font-family));
      font-size: var(--vscode-svelte-font-size, var(--vscode-font-size));
      line-height: var(--vscode-svelte-line-height, 1.4);
    }

    button {
      display: inline-flex;
      gap: 4px;
      align-items: center;
      padding: 6px 0;
      border: 0;
      border-block-end: 1px solid transparent;
      background: none;
      color: var(--vscode-panelTitle-inactiveForeground, var(--vscode-foreground));
      font: inherit;
      cursor: pointer;
    }

    button:hover,
    [aria-selected="true"] {
      color: var(--vscode-panelTitle-activeForeground, var(--vscode-foreground));
    }

    [aria-selected="true"] {
      border-block-end-color: var(--vscode-panelTitle-activeBorder, var(--vscode-focusBorder));
    }

    .panel {
      padding-block: 12px;
    }
  }
</style>
