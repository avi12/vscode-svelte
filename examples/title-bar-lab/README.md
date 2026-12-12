# Title Bar Lab

Buttons with a state of their own, from `defineTitleBarAction`:

- `entrypoints/wrap.ts`: a two-state toggle in the editor's title bar (an SVG file per state) and in the status bar
- `entrypoints/sort.ts`: a three-state cycle in the Items view's title bar (codicons), which sorts the view

`bun run dev` runs it; editing a state's title or icon swaps the manifest live, and the state a button is in survives
the swap. See [the guide](../../docs/guide/title-bar.md).
