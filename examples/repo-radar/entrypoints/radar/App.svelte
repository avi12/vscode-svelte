<script lang="ts">
  import { removePreview } from "vscode-svelte/page";
  import type { HostLink } from "vscode-svelte/page";

  import { REFRESH_COMMAND } from "@/utils/ids.ts";
  import { MESSAGE } from "@/utils/messages.ts";
  import { FIELD } from "@/utils/protocol.ts";
  import type { HostMessage, PageMessage, Repository } from "@/utils/protocol.ts";

  interface Props {
    host: HostLink<PageMessage, HostMessage>;
  }

  const { host }: Props = $props();

  let repository = $state<Repository>();

  function requestState() {
    host.post({ type: MESSAGE.REQUEST_STATE });
  }

  $effect(() => {
    const stopReceiving = host.onMessage(message => {
      if (message.repository === undefined) {
        return;
      }

      repository = message.repository;
      removePreview();
    });
    const stopWatchingSwaps = host.onHostSwap(requestState);
    requestState();
    return () => {
      stopReceiving();
      stopWatchingSwaps();
    };
  });
</script>

<main>
  {#if repository}
    <img alt="" height="48" src={repository.owner[FIELD.AVATAR]} width="48" />
    <h2>{repository[FIELD.NAME]}</h2>
    <p>{repository[FIELD.STARS].toLocaleString()} stars</p>
    <p>{repository[FIELD.OPEN_ISSUES].toLocaleString()} open issues and pull requests</p>
    <a href="command:{REFRESH_COMMAND}">Refresh</a>
  {/if}
</main>

<style>
  main {
    color: var(--vscode-foreground);
    font-family: var(--vscode-font-family);
  }
</style>
