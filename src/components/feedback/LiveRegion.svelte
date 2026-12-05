<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";

  import { LiveRegionRole } from "#components/options.ts";

  interface Props extends HTMLAttributes<HTMLDivElement> {
    /** `status` for a state ("Working"), `log` for a list that grows (chat messages), `alert` for what cannot wait. */
    role?: LiveRegionRole;
    /** Says the whole region again when any of it changes, rather than only what was added. */
    atomic?: boolean;
    /** What the region holds; assistive technology says what changes in it, so mount the region before its content. */
    children?: Snippet;
  }

  const { role = LiveRegionRole.STATUS, atomic = false, children, ...rest }: Props = $props();
</script>

<!-- `status` and `log` are polite and `alert` is assertive by the ARIA roles themselves -->
<div {...rest} aria-atomic={atomic} {role}>{@render children?.()}</div>
