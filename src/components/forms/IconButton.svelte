<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLButtonAttributes } from "svelte/elements";

  import { ButtonAppearance } from "#components/options.ts";
  import Button from "./Button.svelte";

  interface Props extends Omit<HTMLButtonAttributes, "children"> {
    /** The accessible name, without the role: "Close", not "Close button". An icon has no text to give one. */
    label: string;
    /** What assistive technology says after the name. */
    description?: string;
    /** The icon, which assistive technology skips: give an `svg` `aria-hidden="true"`. */
    children: Snippet;
  }

  const { children, ...rest }: Props = $props();
</script>

<Button {...rest} appearance={ButtonAppearance.ICON}>{@render children()}</Button>
