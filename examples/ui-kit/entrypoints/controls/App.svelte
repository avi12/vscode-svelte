<script lang="ts">
  import { Divider, Tabs } from "vscode-svelte/components";

  import FormsPanel from "./FormsPanel.svelte";
  import NativePanel from "./NativePanel.svelte";
  import StatusPanel from "./StatusPanel.svelte";

  const Panel = {
    FORMS: "forms",
    NATIVE: "native",
    STATUS: "status"
  } as const;

  const tabs = [
    {
      id: Panel.FORMS,
      label: "Forms"
    },
    {
      id: Panel.NATIVE,
      label: "Native UI"
    },
    {
      id: Panel.STATUS,
      label: "Status",
      badge: 2
    }
  ];
</script>

<Tabs label="Showcase" {tabs}>
  {#snippet panel(id)}
    {#if id === Panel.FORMS}
      <FormsPanel />
    {:else if id === Panel.NATIVE}
      <NativePanel />
    {:else}
      <StatusPanel />
    {/if}
  {/snippet}
</Tabs>
<Divider />
