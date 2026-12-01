<script lang="ts">
  import type { Snippet } from "svelte";

  import { MESSAGE } from "@/utils/messages.ts";
  import type { Colors, HostMessage } from "@/utils/protocol.ts";
  import type { PaletteLink } from "./mount-page.ts";

  interface Props {
    host: PaletteLink;
    /** Renders a valid palette's colors. */
    children: Snippet<[Colors]>;
  }

  const { host, children }: Props = $props();

  let palette = $state.raw<HostMessage>();

  function requestState() {
    host.post({ type: MESSAGE.REQUEST_STATE });
  }

  $effect(() => {
    const stopReceiving = host.onMessage(message => {
      palette = message;
    });
    // The new host code knows nothing of this page yet: ask it for the palette again
    const stopWatchingSwaps = host.onHostSwap(requestState);
    requestState();
    return () => {
      stopReceiving();
      stopWatchingSwaps();
    };
  });
</script>

<main>
  {#if palette === undefined}
    <p>Loading…</p>
  {:else if palette.title === ""}
    <p>Open a <code>*.palette.json</code> file.</p>
  {:else}
    <h1>{palette.title}</h1>
    {#if palette.colors === null}
      <p role="alert">This file is not a valid palette. Reopen it with the text editor to fix it.</p>
    {:else}
      {@render children(palette.colors)}
    {/if}
  {/if}
</main>

<style>
  main {
    display: grid;
    gap: 16px;
    align-content: start;
    padding-block: 16px;
    color: var(--vscode-foreground);
    font-family: var(--vscode-font-family);
    font-size: var(--vscode-font-size);
  }

  h1 {
    margin: 0;
    font-size: 1.4em;
  }

  p {
    margin: 0;
    color: var(--vscode-descriptionForeground);
  }
</style>
