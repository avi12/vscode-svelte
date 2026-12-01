<script lang="ts">
  import type { HostLink } from "vscode-svelte/page";

  import { MAX_STEP, MESSAGE } from "@/utils/messages.ts";
  import type { HostMessage, PageMessage } from "@/utils/protocol.ts";
  import { pageState } from "./page-state.svelte.ts";

  interface Props {
    host: HostLink<PageMessage, HostMessage>;
  }

  const { host }: Props = $props();

  function requestState() {
    host.post({ type: MESSAGE.REQUEST_STATE });
  }

  $effect(() => {
    const stopReceiving = host.onMessage(message => {
      pageState.count = message.count;
    });
    // The new host code knows nothing of this page yet: ask it for the count again
    const stopWatchingSwaps = host.onHostSwap(() => {
      pageState.swaps += 1;
      requestState();
    });
    requestState();
    return () => {
      stopReceiving();
      stopWatchingSwaps();
    };
  });
</script>

<main>
  <p class="count" aria-live="polite">{pageState.count ?? "…"}</p>
  <div class="row">
    <label for="step">Step</label>
    <input id="step" max={MAX_STEP} min="1" type="number" bind:value={pageState.step} />
  </div>
  <div class="row">
    <button disabled={!pageState.isStepValid} onclick={() => host.post({ type: MESSAGE.INCREMENT, by: pageState.step })}>Add step</button>
    <button class="secondary" onclick={() => host.post({ type: MESSAGE.RESET })}>Reset</button>
  </div>
  <p class="note">Host swaps this page lived through: {pageState.swaps}</p>
</main>

<style>
  main {
    display: grid;
    gap: 12px;
    padding-block: 12px;
    font-family: var(--vscode-font-family);
    font-size: var(--vscode-font-size);
  }

  .count {
    margin: 0;
    color: var(--vscode-foreground);
    font-weight: 600;
    font-size: 3em;
    font-variant-numeric: tabular-nums;
  }

  .row {
    display: flex;
    gap: 8px;
    align-items: center;
  }

  input {
    width: 7ch;
    padding: 4px 6px;
    border: 1px solid var(--vscode-input-border, transparent);
    border-radius: 2px;
    background: var(--vscode-input-background);
    color: var(--vscode-input-foreground);
    font: inherit;
  }

  input:focus {
    outline: 1px solid var(--vscode-focusBorder);
    outline-offset: -1px;
  }

  button {
    padding: 4px 12px;
    border: 1px solid var(--vscode-button-border, transparent);
    border-radius: 2px;
    background: var(--vscode-button-background);
    color: var(--vscode-button-foreground);
    font: inherit;
    cursor: pointer;
  }

  button:focus-visible {
    outline: 1px solid var(--vscode-focusBorder);
    outline-offset: 2px;
  }

  button:disabled {
    opacity: 0.5;
    cursor: default;
  }

  button:hover:not(:disabled) {
    background: var(--vscode-button-hoverBackground);
  }

  .secondary {
    background: var(--vscode-button-secondaryBackground);
    color: var(--vscode-button-secondaryForeground);
  }

  .secondary:hover:not(:disabled) {
    background: var(--vscode-button-secondaryHoverBackground);
  }

  .note {
    margin: 0;
    color: var(--vscode-descriptionForeground);
  }
</style>
