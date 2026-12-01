<script lang="ts">
  import { Badge, Link, ProgressBar, ProgressRing, Table } from "vscode-svelte/components";

  const columns = [
    {
      key: "task",
      label: "Task"
    },
    {
      key: "seconds",
      label: "Seconds"
    }
  ] as const;
  const rows = [
    {
      task: "Type check",
      seconds: 4
    },
    {
      task: "Tests",
      seconds: 3
    }
  ];
</script>

<div class="stack">
  <ProgressBar label="Build" value={60} />
  <ProgressBar label="Indexing" />
  <p><ProgressRing label="Loading" /> Loading <Badge>{rows.length}</Badge></p>
  <Table caption="Last run" {columns} {rows} />
  <Table caption="Reports" {columns} hideCaption {rows}>
    {#snippet cell({ row, column })}
      {#if column.key === "task"}
        <Link href="https://code.visualstudio.com/api">{row.task}</Link>
      {:else}
        <Badge>{row.seconds}</Badge>
      {/if}
    {/snippet}
  </Table>
</div>

<style>
  .stack {
    display: grid;
    gap: 12px;
    padding-block: 12px;
  }
</style>
