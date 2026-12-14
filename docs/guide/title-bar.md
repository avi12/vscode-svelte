# Title bar

## Buttons at the top of an area

`defineTitleBarAction` (from `vscode-svelte/entrypoints`) is one entrypoint for a command button that VS Code shows in a
title bar or the status bar. It has states, each with its own icon and title, so a toggle or a cycle is one file:

```ts
// entrypoints/wrap.ts
import { defineTitleBarAction, StatusBarSide, TitleBarPlace } from "vscode-svelte/entrypoints";

export default defineTitleBarAction({
  command: "lab.wrap",
  title: "Toggle Word Wrap",
  states: [
    { id: "off", title: "Wrap Lines", icon: "assets/sun.svg", text: "No Wrap" },
    { id: "on", title: "Unwrap Lines", icon: "$(word-wrap)", text: "Wrap" }
  ],
  places: [
    { place: TitleBarPlace.EDITOR_TITLE, order: 1 },
    { place: TitleBarPlace.STATUS_BAR, side: StatusBarSide.RIGHT }
  ],
  run: ({ state, setState }) => setState(state === "on" ? "off" : "on")
});
```

| Place              | Where it shows                                    | Menu id               |
| ------------------ | ------------------------------------------------- | --------------------- |
| `EDITOR_TITLE`     | beside the editor's tabs                          | `editor/title`        |
| `EDITOR_TITLE_RUN` | in the editor's run dropdown                      | `editor/title/run`    |
| `VIEW_TITLE`       | the title bar of the view named by `viewId`       | `view/title`          |
| `TITLE_BAR`        | the window's title bar, beside the command center | `titleBar` (proposed) |
| `STATUS_BAR`       | the status bar, on `side` with `priority`         | a status bar item     |

## How it works

A menu takes its icon from the command it runs, so `build` and `dev` write one command per state
(`<command>.<state id>`), hidden from the Command Palette, and give its menu entries the `when`
`<command>.state == <id>`. The first state also shows while the key is unset, so the button is there before the
extension activates. `<command>` itself is the palette entry and the status bar item's command. Every press runs `run`
with the current state; `setState` sets the context key, the status bar item and the stored state in order, so the
last call wins.

- **Hot swaps**: editing a state's title or icon changes the manifest, which `dev` applies live; the code swaps like
  any entrypoint, and the state is read back from the workspace state, so a button never jumps back
- **Icons**: the one `Icon` model, shared with the gutter. In a title bar VS Code reads the icon from the manifest,
  which takes a codicon or a file of the extension (`.svg`, `.png`, light and dark alike), so `{ svg }`,
  `{ dataUri }`, `{ text }` and `{ glyph }` stop the build with the command named. The status bar draws text: a codicon
  or a `text` icon, then `text`
- **Accessibility**: a state's `title` is the button's tooltip and accessible name, and the status bar item's label
- **Web (vscode.dev)**: menus, context keys and the status bar all work in the web extension host; nothing degrades

## What VS Code does not allow

- **The command center**: only VS Code's own commands show there. `TITLE_BAR` is the nearest place, and it is a
  proposed menu (`contribTitleBar` in `enabledApiProposals`), which the Marketplace refuses; VS Code ignores the entry
  without the proposal
- **Images in the status bar**: an item is text with codicons, so a file or inline image cannot show there
- **A Svelte component in a title bar or the status bar**: neither hosts a webview. The nearest is a webview view in
  the panel or a sidebar (`defineWebviewViewProvider`, see `examples/counter-view`), with a title bar action that runs
  `<viewId>.focus` to open it, and title bar actions on the view's own title bar

The example is `examples/title-bar-lab`: a toggle in the editor title and the status bar, and a three-state sort in a
view's title bar.
