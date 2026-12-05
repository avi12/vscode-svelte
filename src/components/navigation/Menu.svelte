<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLButtonAttributes } from "svelte/elements";

  import "#components/base.css";
  import Button from "#components/forms/Button.svelte";
  import { ButtonAppearance, MenuAlign, MenuDirection } from "#components/options.ts";
  import { provideMenu } from "./menu-context.ts";

  interface Props extends Omit<HTMLButtonAttributes, "children"> {
    /** The accessible name of the button and its menu. */
    label: string;
    appearance?: ButtonAppearance;
    direction?: MenuDirection;
    align?: MenuAlign;
    open?: boolean;
    /** The button's content. */
    trigger: Snippet;
    /** The `MenuItem`s, given the function that closes the menu. */
    children: Snippet<[() => void]>;
  }

  let {
    label,
    appearance = ButtonAppearance.SECONDARY,
    direction = MenuDirection.DOWN,
    align = MenuAlign.START,
    open = $bindable(false),
    trigger,
    children,
    ...rest
  }: Props = $props();

  const id = $props.id();
  const ANCHOR = `--vscode-svelte-menu-${id}`;
  let menu = $state<HTMLElement>();

  function close() {
    menu?.hidePopover();
  }

  provideMenu({ close });

  function items() {
    return [...(menu?.querySelectorAll<HTMLElement>('[role^="menuitem"]:not(:disabled)') ?? [])];
  }

  /** The keys of a menu of the ARIA practices; the browser itself closes it on Escape. */
  function onkeydown(event: KeyboardEvent) {
    if (event.key === "Tab") {
      close();
      return;
    }

    const all = items();
    const index = all.findIndex(item => item === document.activeElement);
    const targets: Record<string, number> = {
      ArrowDown: index + 1,
      ArrowUp: Math.max(index, 0) - 1,
      Home: 0,
      End: all.length - 1
    };
    const target = targets[event.key];
    if (target === undefined) {
      return;
    }

    event.preventDefault();
    all[(target + all.length) % all.length]?.focus();
  }

  function ontoggle(event: ToggleEvent) {
    open = event.newState === "open";

    if (!open) {
      return;
    }

    const all = items();
    const checked = all.find(item => item.getAttribute("aria-checked") === "true");
    (checked ?? all[0])?.focus();
  }
</script>

<!-- A native popover: the browser handles light dismiss, Escape and the top layer; CSS anchors it to its button -->
<Button
  {...rest}
  style="--vscode-svelte-menu-anchor: {ANCHOR}; {rest.style ?? ''}"
  class={["vscode-svelte-menu-trigger", rest.class]}
  {appearance}
  aria-controls={id}
  aria-expanded={open}
  aria-haspopup="menu"
  aria-label={label}
  popovertarget={id}
>
  {@render trigger()}
</Button>
<div
  bind:this={menu}
  {id}
  style:position-anchor={ANCHOR}
  class={["vscode-svelte-menu", direction, align]}
  aria-label={label}
  {onkeydown}
  {ontoggle}
  popover="auto"
  role="menu"
  tabindex="-1"
>
  {@render children(close)}
</div>

<style>
  :global(.vscode-svelte-menu-trigger) {
    anchor-name: var(--vscode-svelte-menu-anchor);
  }

  .vscode-svelte-menu {
    position: fixed;
    inset: auto;
    overflow-y: auto;
    min-width: var(--vscode-svelte-menu-min-width, max(14em, anchor-size(width)));
    max-width: var(--vscode-svelte-menu-max-width, min(24em, calc(100vw - 16px)));
    max-height: var(--vscode-svelte-menu-max-height, min(60vh, 28em));
    margin: 0;
    padding: 4px;
    border:
      1px solid
      var(--vscode-svelte-menu-border-color, var(--vscode-menu-border, var(--vscode-contrastBorder, rgb(128 128 128 / 0.35))));
    border-radius: var(--vscode-svelte-menu-radius, 4px);
    background: var(--vscode-svelte-menu-background, var(--vscode-menu-background));
    color: var(--vscode-svelte-menu-foreground, var(--vscode-menu-foreground, var(--vscode-foreground)));
    font-family: var(--vscode-svelte-font-family, var(--vscode-font-family));
    font-size: var(--vscode-svelte-font-size, var(--vscode-font-size));
    white-space: nowrap;
    box-shadow: 0 2px 8px var(--vscode-widget-shadow, transparent);
    position-try-fallbacks: flip-block, flip-inline;
  }

  .down {
    top: calc(anchor(bottom) + 4px);
  }

  .up {
    bottom: calc(anchor(top) + 4px);
  }

  .start {
    left: anchor(left);
  }

  .end {
    right: anchor(right);
  }
</style>
