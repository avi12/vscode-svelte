<script generics="Value extends string" lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";

  import "#components/base.css";
  import type { Segment } from "#components/options.ts";

  interface Props extends Omit<HTMLAttributes<HTMLDivElement>, "onselect"> {
    /** What the segments choose between, for assistive technology. */
    label: string;
    options: readonly Segment<Value>[];
    value?: Value | undefined;
    /** Called with the segment the user picks. */
    onselect?(value: Value): void;
    /** Draws a segment's content, in place of its `label`. */
    option?: Snippet<[Segment<Value>]> | undefined;
  }

  let { label, options, option: content, value = $bindable(), onselect, ...rest }: Props = $props();

  const name = $props.id();
</script>

<!-- Native radios, so the browser handles the arrow keys and the single tab stop -->
<div {...rest} class={["vscode-svelte-segmented", rest.class]} aria-label={label} role="radiogroup">
  {#each options as option (option.value)}
    <label {...option.attributes} class={["vscode-svelte-control", option.attributes?.class]}>
      <input
        {name}
        class="vscode-svelte-visually-hidden"
        checked={option.value === value}
        disabled={option.disabled}
        onchange={() => {
          value = option.value;
          onselect?.(option.value);
        }}
        onkeydown={event => {
          // Enter picks the segment, rather than submitting a form around the control
          if (event.key === "Enter") {
            event.preventDefault();
            event.currentTarget.click();
          }
        }}
        type="radio"
        value={option.value}
      />
      {#if content}
        {@render content(option)}{:else}{option.label}{/if}
    </label>
  {/each}
</div>

<style>
  @layer vscode-svelte {
    @media (forced-colors: active) {
      label:has(:checked) {
        background: Highlight;
        color: HighlightText;
      }
    }

    .vscode-svelte-segmented {
      display: inline-flex;
      overflow: hidden;
      border:
        1px solid
        var(--vscode-svelte-segmented-border-color, var(--vscode-input-border, var(--vscode-contrastBorder, rgb(128 128 128 / 0.35))));
      border-radius: var(--vscode-svelte-segmented-radius, 2px);
      color: var(--vscode-foreground);
      font-family: var(--vscode-svelte-font-family, var(--vscode-font-family));
      font-size: var(--vscode-svelte-font-size, var(--vscode-font-size));
      line-height: var(--vscode-svelte-line-height, 1.4);
    }

    label {
      position: relative;
      display: inline-flex;
      justify-content: center;
      align-items: center;
      min-height: var(--vscode-svelte-segmented-min-height, 24px);
      padding: var(--vscode-svelte-segmented-padding, 0 8px);
      color: inherit;
      font: inherit;
      cursor: pointer;
    }

    label:hover {
      background: var(--vscode-svelte-segmented-hover-background, var(--vscode-toolbar-hoverBackground));
    }

    label:has(:checked) {
      background: var(--vscode-svelte-segmented-checked-background, var(--vscode-list-activeSelectionBackground));
      color: var(--vscode-svelte-segmented-checked-foreground, var(--vscode-list-activeSelectionForeground));
      outline: 1px solid var(--vscode-contrastActiveBorder, transparent);
      outline-offset: -1px;
    }

    label:has(:focus-visible) {
      outline: 1px solid var(--vscode-focusBorder);
      outline-offset: -1px;
    }

    label:has(:disabled) {
      opacity: var(--vscode-svelte-disabled-opacity, 0.4);
      cursor: default;
    }
  }
</style>
