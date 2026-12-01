<script lang="ts">
  import {
    Button,
    ButtonAppearance,
    Checkbox,
    Menu,
    MenuItem,
    RadioGroup,
    SegmentedControl,
    Select,
    TextArea,
    TextField
  } from "vscode-svelte/components";

  const INITIAL = {
    name: "",
    notes: "",
    language: "svelte",
    indent: "spaces",
    isFormatted: true
  };

  let form = $state({ ...INITIAL });

  const languages = [
    {
      value: "svelte",
      label: "Svelte"
    },
    {
      value: "typescript",
      label: "TypeScript"
    }
  ];
  const indents = [
    {
      value: "spaces",
      label: "Spaces"
    },
    {
      value: "tabs",
      label: "Tabs"
    }
  ];
  const lineEnds = [
    {
      value: "lf",
      label: "LF"
    },
    {
      value: "crlf",
      label: "CRLF"
    }
  ];
  const templates = ["Empty", "Counter"];
  let lineEnd = $state("lf");
  let template = $state("Empty");
  let message = $state("");
  const nameError = $derived(form.name.includes(" ") ? "A name has no spaces" : undefined);
</script>

<div class="stack">
  <TextField description="Used as the folder name" error={nameError} label="Project name" bind:value={form.name} />
  <TextArea label="Notes" bind:value={form.notes} />
  <TextArea autoGrow hideLabel label="Message" placeholder="Grows as you type" bind:value={message} />
  <SegmentedControl label="Line endings" options={lineEnds} bind:value={lineEnd} />
  <Select label="Language" options={languages} bind:value={form.language} />
  <RadioGroup label="Indentation" options={indents} bind:value={form.indent} />
  <Checkbox bind:checked={form.isFormatted}>Format on save</Checkbox>
  <div class="actions">
    <Button disabled={!form.name || nameError !== undefined}>Create</Button>
    <Button appearance={ButtonAppearance.SECONDARY} onclick={() => (form = { ...INITIAL })}>Reset</Button>
    <Button appearance={ButtonAppearance.TRANSPARENT}>Help</Button>
    <Button appearance={ButtonAppearance.ICON} aria-label="Add">+</Button>
    <Menu label="Template">
      {#snippet trigger()}
        {template}
      {/snippet}
      {#each templates as name (name)}
        <MenuItem checked={name === template} onclick={() => (template = name)}>{name}</MenuItem>
      {/each}
    </Menu>
  </div>
</div>

<style>
  .stack {
    display: grid;
    gap: 12px;
    padding-block: 12px;
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
</style>
