<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAnchorAttributes } from "svelte/elements";

  import { ariaDescription } from "#components/aria-description.ts";
  import "#components/base.css";

  interface Props extends HTMLAnchorAttributes {
    /** VS Code opens a web link itself, after asking the user about an untrusted domain. */
    href: string;
    children: Snippet;
    /** The accessible name, when the text alone does not say where the link goes ("here"). */
    label?: string;
    /** What assistive technology says after the name. */
    description?: string;
  }

  const { href, children, label, description, ...rest }: Props = $props();
</script>

<a
  {...rest}
  class={["vscode-svelte-control", rest.class]}
  {...ariaDescription(description)}
  aria-label={label ?? rest["aria-label"]}
  {href}
>{@render children()}</a>

<style>
  @layer vscode-svelte {
    /* A link reads in the size and line of the text it sits in */
    a {
      color: var(--vscode-svelte-link-foreground, var(--vscode-textLink-foreground));
      font: inherit;
      text-decoration: underline;
    }

    a:hover,
    a:active {
      color: var(--vscode-svelte-link-active-foreground, var(--vscode-textLink-activeForeground));
    }
  }
</style>
