<script generics="Row extends Record<string, unknown>" lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLTableAttributes } from "svelte/elements";

  import "#components/base.css";
  import type { TableColumn } from "#components/options.ts";

  interface Props extends HTMLTableAttributes {
    /** Names the table; omit only when the text around it does. */
    caption?: string | undefined;
    /** Keeps the caption for assistive technology only. */
    hideCaption?: boolean;
    columns: readonly TableColumn<Row>[];
    rows: readonly Row[];
    /** A header cell's content, in place of the column's `label`. */
    heading?: Snippet<[TableColumn<Row>]>;
    /** A body cell's content, in place of the row's value as text. */
    cell?: Snippet<[{
      row: Row;
      column: TableColumn<Row>;
      index: number
    }]>;
  }

  const { caption, children, hideCaption = false, columns, rows, heading, cell, ...rest }: Props = $props();
</script>

<table {...rest} class={["table", rest.class]}>
  {#if children || caption !== undefined}
    <caption class={{ "vscode-svelte-visually-hidden": hideCaption }}>{#if children}
      {@render children()}{:else}{caption}{/if}</caption>
  {/if}
  <thead>
    <tr>
      {#each columns as column (column.key)}
        <th scope="col">
          {#if heading}
            {@render heading(column)}
          {:else}
            {column.label}
          {/if}
        </th>
      {/each}
    </tr>
  </thead>
  <tbody>
    {#each rows as row, index (index)}
      <tr>
        {#each columns as column (column.key)}
          <td>
            {#if cell}
              {@render cell({ row, column, index })}
            {:else}
              {row[column.key]}
            {/if}
          </td>
        {/each}
      </tr>
    {/each}
  </tbody>
</table>

<style>
  @layer vscode-svelte {
    .table {
      width: var(--vscode-svelte-table-width, 100%);
      border-collapse: collapse;
      color: var(--vscode-foreground);
      font-family: var(--vscode-svelte-font-family, var(--vscode-font-family));
      font-size: var(--vscode-svelte-font-size, var(--vscode-font-size));
    }

    caption {
      padding-block-end: 4px;
      font-weight: 600;
      text-align: start;
    }

    th,
    td {
      padding: var(--vscode-svelte-table-cell-padding, 4px 8px);
      border-block-end: 1px solid var(--vscode-widget-border, var(--vscode-contrastBorder, transparent));
      text-align: start;
    }

    th {
      text-align: var(--vscode-svelte-table-heading-align, start);
    }

    tbody tr:hover {
      background: var(--vscode-svelte-table-hover-background, var(--vscode-list-hoverBackground));
    }
  }
</style>
