<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLButtonAttributes } from "svelte/elements";

  import { ariaDescription } from "#components/aria-description.ts";
  import "#components/base.css";
  import { ButtonAppearance } from "#components/options.ts";

  interface BaseProps extends HTMLButtonAttributes {
    children: Snippet;
    /** What assistive technology says after the name. */
    description?: string;
  }

  interface Props extends BaseProps {
    appearance?: ButtonAppearance;
    /** The accessible name when the content does not give one, or says less: "Close", not "Close button". */
    label?: string;
  }

  const { appearance = ButtonAppearance.PRIMARY, children, type = "button", label, description, ...rest }: Props =
    $props();
</script>

<button
  {...rest}
  class={["vscode-svelte-control", appearance, rest.class]}
  {...ariaDescription(description)}
  aria-label={label ?? rest["aria-label"]}
  {type}
>
  {@render children()}
</button>

<style>
  @layer vscode-svelte {
    button {
      display: inline-flex;
      gap: 4px;
      justify-content: center;
      align-items: center;
      min-width: var(--vscode-svelte-button-min-width, var(--min-size, auto));
      min-height: var(--vscode-svelte-button-min-height, var(--min-size, auto));
      padding: var(--vscode-svelte-button-padding, var(--padding, 4px 11px));
      border: 1px solid var(--vscode-svelte-button-border-color, var(--border-color));
      border-radius: var(--vscode-svelte-button-radius, 2px);
      background: var(--vscode-svelte-button-background, var(--background));
      color: var(--vscode-svelte-button-foreground, var(--foreground));
      cursor: pointer;
      transition: var(--vscode-svelte-button-transition, none);
    }

    button:disabled {
      color: var(--vscode-svelte-disabled-foreground, var(--vscode-svelte-button-foreground, var(--foreground)));
    }

    button:enabled:hover {
      background: var(--vscode-svelte-button-hover-background, var(--hover-background));
    }

    .primary {
      --border-color: var(--vscode-button-border, var(--vscode-contrastBorder, transparent));
      --background: var(--vscode-button-background);
      --foreground: var(--vscode-button-foreground);
      --hover-background: var(--vscode-button-hoverBackground);
    }

    .secondary {
      --border-color: var(--vscode-button-border, var(--vscode-contrastBorder, transparent));
      --background: var(--vscode-button-secondaryBackground);
      --foreground: var(--vscode-button-secondaryForeground);
      --hover-background: var(--vscode-button-secondaryHoverBackground);
    }

    /* `inherit` cannot travel through a custom property, so these take their text colour here */
    .transparent,
    .icon {
      --border-color: var(--vscode-contrastBorder, transparent);
      --background: transparent;
      --hover-background: var(--vscode-toolbar-hoverBackground);

      color: var(--vscode-svelte-button-foreground, inherit);
    }

    .icon {
      --min-size: 22px;
      --padding: 2px;
    }

    .transparent:disabled,
    .icon:disabled {
      color: var(--vscode-svelte-disabled-foreground, var(--vscode-svelte-button-foreground, inherit));
    }
  }
</style>
