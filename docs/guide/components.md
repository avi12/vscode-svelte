# Components and styling

## Components

`vscode-svelte/components` holds Svelte 5 controls after VS Code's
[webview guidelines](https://code.visualstudio.com/api/ux-guidelines/webviews): plain HTML elements, styled from the
`--vscode-*` theme variables, which work under the built page's strict policy. Other attributes pass to the element,
and a page bundles only what it imports

```svelte
<script lang="ts">
  import { Button, TextField } from "vscode-svelte/components";

  let name = $state("");
</script>

<TextField label="Name" bind:value={name} />
<Button disabled={!name}>Create</Button>
```

| Component          | Props besides the element's attributes                                                   | Bindable                   |
| ------------------ | ---------------------------------------------------------------------------------------- | -------------------------- |
| `Button`           | `appearance` (`ButtonAppearance`), `label`, `description`, `children`                    |                            |
| `IconButton`       | `label` (required), `description`, `children`: the icon                                  |                            |
| `Checkbox`         | `children`, the label                                                                    | `checked`, `indeterminate` |
| `RadioGroup`       | `label` or `children`, `options` (`Option[]`), `option` snippet                          | `value`                    |
| `SegmentedControl` | `label`, `options` (`Segment[]`), `option` snippet, `onselect`                           | `value`                    |
| `Select`           | `label` or `children`, `hideLabel`, `options`, `icon` snippet, `description`, `error`    | `value`                    |
| `TextField`        | `label` or `children`, `type` (`TextFieldType`), `description`, `error`                  | `value`                    |
| `TreeSelect`       | `label`, `options` (as `Select`'s), `icon` snippet, `onselect`, `search`                 | `value`                    |
| `TextArea`         | `label` or `children`, `hideLabel`, `autoGrow`, `description`, `error`, `rows`           | `value`, `element`         |
| `Menu`             | `label`, `trigger` and `children` snippets, `appearance`, `direction`, `align`           | `open`                     |
| `MenuItem`         | `checked`, `keepOpen`, `label`, `description`, `children`; inside a `Menu`               |                            |
| `Tabs`             | `label`, `tabs` (`TabItem[]`), `panel` and `tab` snippets                                | `selected`                 |
| `Table`            | `columns`, `rows`, `caption` or `children`, `hideCaption`; `heading` and `cell` snippets |                            |
| `Link`             | `href`, `label`, `description`, `children`; takes the font of its text                   |                            |
| `LiveRegion`       | `role` (`LiveRegionRole`), `atomic`, `children`                                          |                            |
| `Badge`            | `children`                                                                               |                            |
| `Divider`          |                                                                                          |                            |
| `ProgressBar`      | `label`, `value` (omit while unknown), `max`                                             |                            |
| `ProgressRing`     | `label`                                                                                  |                            |

`Select`'s `options` take `OptionGroup`s (`{ label, options }`) beside plain options. Where the browser has
customizable selects the list is drawn as VS Code's, and elsewhere it is the system's. The list cannot leave its page: it
takes the room above or below the control and scrolls in it. `--vscode-svelte-select-list-area` (a `position-area`) says
which side it opens on first

### Text children

Write a control's text between its tags, as in HTML, with elements mixed in. In `TextField`, `TextArea`, `Select` and
`RadioGroup` it is the label, and in `Table` the caption; `label` (or `caption`) is the string form. Data-driven items
take a snippet instead: `option` of `RadioGroup` and `SegmentedControl`, `tab` of `Tabs`

```svelte
<TextField bind:value={name}>Name <small>(required)</small></TextField>
<Button><MyIcon /> Create</Button>
```

### Styling

Style a component as you would a plain element: `class`, `style` and other attributes go to the element that draws it
(the `input`, `textarea`, `select` or `button`; a `ProgressBar`'s track). The theme's defaults are in the
`@layer vscode-svelte` CSS layer, so your rules win whatever their specificity: font, colour, caret colour, background,
padding, border, line height, `::placeholder`, `::selection`

```svelte
<TextArea class="reply" label="Reply" />

<style>
  :global(.reply) {
    padding: 8px;
    font-family: var(--vscode-editor-font-family);
    caret-color: var(--vscode-focusBorder);
  }

  :global(.reply::placeholder) {
    font-style: italic;
  }
</style>
```

An element rule of yours reaches the components too, and beats their theme look. To keep a reset off them, write
`button:where(:not(.vscode-svelte-control))`, or put it in a layer declared before `vscode-svelte`

The page's `color-scheme` follows VS Code's theme, so `light-dark(#fff, #222)`, system colors such as `Canvas` and the
browser's own controls do too. It is set on `body`. Leave `:root` without a dark scheme: a dark root paints the page
opaque, and a view in the side bar loses VS Code's background

### Accessibility

Every control has an accessible name and the keyboard behaviour of its pattern in the
[WAI-ARIA authoring practices](https://www.w3.org/WAI/ARIA/apg/): `Menu` (menu button), `Tabs` (tab list, arrow keys,
one tab stop), `SegmentedControl` and `RadioGroup` (native radios), `Select` (a native `select`), `TreeSelect` (a button opening a tree view, whose groups open and close; a choice in no group reads as a heading unless its option has `isRow`), `Table` (a captioned table)

- A control with text takes its name from it. One without (an icon) takes `label`, which `IconButton` requires by its type
  (a `Button` takes it too); a `Link`, `Checkbox` and `MenuItem` take `label` too, for text that does
  not say enough ("here"). Give the name without the role: "Close", not "Close button"
- `description` is what is said after the name (`aria-description`); a `TextField`, `TextArea` and `Select` tie theirs
  and their `error` to the control with `aria-describedby`, and an `error` is announced as an alert
- For a hover, use `{@attach tooltip(text)}`, not `title`: it looks as VS Code’s, shows on keyboard focus too, and
  closes with Escape
- `LiveRegion` announces what changes in it without moving the focus: `status` (the default) for a state, `log` for
  messages that are added, `alert` for what cannot wait. Mount it before its content appears, and keep it in the page
  rather than inside what is added and removed
- Focus shows as VS Code's `focusBorder` outline, which a `--vscode-svelte-focus-offset` moves; `forced-colors` and
  `prefers-reduced-motion` are honoured by the progress controls, the segmented control and the menu
- The tests of this package fail when a component has no accessibility sample or a control in one has no name;
  `findUnnamedControls(html)` in `src/testing/components/accessible-names.ts` is the same check for a page's own markup

### Custom properties

Set these on the component or on any element around it

| Applies to         | Custom properties, each after `--vscode-svelte-`                                                                                                                       |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Every control      | `font-family`, `font-size`, `line-height`, `focus-offset`, `disabled-opacity`                                                                                          |
| `Button`           | `button-` + `background`, `foreground`, `hover-background`, `border-color`, `radius`, `padding`, `min-width`, `min-height`, `transition`; `disabled-foreground`        |
| `SegmentedControl` | `segmented-` + `border-color`, `radius`, `min-height`, `padding`, `hover-background`, `checked-background`, `checked-foreground`                                       |
| `Menu`             | `menu-` + `background`, `foreground`, `border-color`, `radius`, `min-width`, `max-width`, `max-height`, `hover-background`, `checked-background`, `checked-foreground` |
| `Table`            | `table-` + `width`, `cell-padding`, `heading-align`, `hover-background`                                                                                                |
| `Link`             | `link-foreground`, `link-active-foreground`                                                                                                                            |
| `Divider`          | `divider-` + `margin`, `color`, `width`                                                                                                                                |
| `ProgressRing`     | `progress-ring-` + `size`, `color`, `track`, `width`, `radius` (of a 16 unit view box), `dasharray` (of 100), `dashoffset`, `linecap`, `duration`                      |

Each `Button` carries its appearance as a class, and a menu, its button and its items carry `vscode-svelte-menu`,
`vscode-svelte-menu-trigger` and `vscode-svelte-menu-item`

The [`ui-kit` example](../../examples/ui-kit/README.md) shows both
