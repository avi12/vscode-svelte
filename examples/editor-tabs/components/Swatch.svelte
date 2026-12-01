<script lang="ts">
  interface Props {
    color: string;
  }

  const { color }: Props = $props();
</script>

<span style:--swatch={color} class="swatch"></span>

<style>
  .swatch {
    display: block;
    block-size: 100%;
    min-block-size: 28px;
    inline-size: 100%;
    min-inline-size: 48px;
    border: 1px solid var(--vscode-panel-border, transparent);
    border-radius: 2px;
    background: var(--swatch);
  }
</style>
