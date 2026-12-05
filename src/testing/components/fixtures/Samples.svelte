<script lang="ts">
  import Menu from "#components/navigation/Menu.svelte";
  import MenuItem from "#components/navigation/MenuItem.svelte";
  import Tabs from "#components/navigation/Tabs.svelte";
</script>

<Menu appearance="icon" label="Model" trigger={icon}>
  <MenuItem label="Fast">F</MenuItem>
  <MenuItem checked>Careful</MenuItem>
</Menu>
<Tabs
  label="Views"
  panel={view}
  tabs={[
    { id: "a", label: "A" },
    { id: "b", label: "B", badge: 2 }
  ]}
/>

{#snippet icon()}<svg aria-hidden="true"></svg>{/snippet}
{#snippet view(id: string)}<p>{id}</p>{/snippet}
