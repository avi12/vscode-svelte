<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLButtonAttributes } from "svelte/elements";

  import { ariaDescription } from "#components/aria-description.ts";
  import "#components/base.css";
  import { useMenu } from "./menu-context.ts";

  interface Props extends HTMLButtonAttributes {
    /** Set on every item of a choice, `true` on the chosen one. */
    checked?: boolean | undefined;
    /** Leaves the menu open after the click. */
    keepOpen?: boolean;
    children: Snippet;
    /** The accessible name, when the content (an icon) does not give one. */
    label?: string;
    /** What assistive technology says after the name. */
    description?: string;
  }

  const { checked, keepOpen = false, children, onclick, label, description, ...rest }: Props = $props();

  const menu = useMenu();
</script>

<button
  {...rest}
  class={["vscode-svelte-control", "vscode-svelte-menu-item", rest.class]}
  aria-checked={checked}
  {...ariaDescription(description)}
  aria-label={label ?? rest["aria-label"]}
  onclick={event => {
    if (!keepOpen) {
      menu.close();
    }

    onclick?.(event);
  }}
  role={checked === undefined ? "menuitem" : "menuitemradio"}
  tabindex="-1"
  type="button"
>
  {@render children()}
</button>

<style>
  @layer vscode-svelte {
    @media (forced-colors: active) {
      [aria-checked="true"]:enabled {
        background: Highlight;
        color: HighlightText;
      }
    }

    .vscode-svelte-menu-item {
      display: flex;
      gap: 8px;
      justify-content: flex-start;
      align-items: center;
      width: 100%;
      min-height: 26px;
      padding: 3px 8px;
      border: 0;
      border-radius: var(--vscode-svelte-menu-radius, 4px);
      background: transparent;
      color: inherit;
      text-align: start;
      cursor: pointer;
    }

    .vscode-svelte-menu-item:enabled:hover,
    .vscode-svelte-menu-item:enabled:focus-visible {
      background: var(--vscode-svelte-menu-hover-background, var(--vscode-list-hoverBackground));
    }

    [aria-checked="true"]:enabled {
      background: var(--vscode-svelte-menu-checked-background, var(--vscode-list-activeSelectionBackground));
      color: var(--vscode-svelte-menu-checked-foreground, var(--vscode-list-activeSelectionForeground));
      outline: 1px solid var(--vscode-contrastActiveBorder, transparent);
      outline-offset: -1px;
    }

    /* The checked item keeps a focus ring of its own */
    [aria-checked="true"]:focus-visible {
      outline-color: var(--vscode-focusBorder);
    }
  }
</style>
