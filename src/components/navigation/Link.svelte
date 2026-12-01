<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAnchorAttributes } from "svelte/elements";

  import "#components/base.css";

  interface Props extends HTMLAnchorAttributes {
    /** VS Code opens a web link itself, after asking the user about an untrusted domain. */
    href: string;
    children: Snippet;
  }

  const { href, children, ...rest }: Props = $props();
</script>

<a {...rest} class={["vscode-svelte-control", rest.class]} {href}>{@render children()}</a>

<style>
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
</style>
