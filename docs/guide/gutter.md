# The gutter

Three entrypoints draw beside the lines of a document, each redrawn as the document changes and registered anew on a
hot swap (the old decoration types, hover, CodeLens and commands are disposed first). An answer that arrives after a
newer one was asked for is dropped, so a slow `run` never paints over a newer one.

| Entrypoint         | Draws                                                   | VS Code API it uses                                    |
| ------------------ | ------------------------------------------------------- | ------------------------------------------------------ |
| `defineMarkers`    | an icon in the gutter beside a line                     | a decoration type per icon with `gutterIconPath`       |
| `defineGutterText` | a column of text (authors, timings, sizes) before lines | one decoration type whose `before` text each line sets |
| `defineColors`     | a colour square that opens the picker                   | `languages.registerColorProvider`                      |

## Icons

`defineMarkers` (and the title bar) take one icon model, `Icon`, from `vscode-svelte/entrypoints`:

| Shape                                                 | Drawn as                                                   |
| ----------------------------------------------------- | ---------------------------------------------------------- |
| `"media/a.svg"`, `"/abs/a.png"`                       | the file, from the extension's folder or absolute          |
| `{ svg: "<svg …>" }`                                  | the markup, as a `data:` image                             |
| `{ png: "media/a.png" }`                              | the file                                                   |
| `{ dataUri: "data:image/png;base64,…" }`              | as it is                                                   |
| `{ text: "A", color?, background? }`                  | the text drawn in an SVG square                            |
| `{ glyph: { fontFamily, codePoint, color?, size? } }` | the character in an SVG square; the font must be installed |
| `"$(bug)"`, `{ codicon: "bug", color? }`              | a dot in the gutter, the codicon in the popup (see below)  |

## The text column

The `color` and `background` of a `defineGutterText` line take any CSS color, such as `tomato`,
`var(--vscode-charts-red)` or `color-mix(in oklab, red, blue)`, or the id of a theme color, such as `charts.red`.

## Clicks, popups and menus

VS Code gives extensions no click on the gutter, so a marker's `onClick`, `target` and `menu` are reached three ways,
all running the same action:

1. The popup: resting the pointer on the line (or `Ctrl+K Ctrl+I` from the keyboard) shows the tooltip, the `popup`
   Markdown, and a link per action
2. A CodeLens per action above the line, with `hasCodeLens: true`; the keyboard reaches it too
3. The line number's right-click menu: name `lineMenuCommand` and list it in `package.json`:

```json
{
  "contributes": {
    "commands": [{ "command": "gutterLab.lineActions", "title": "Gutter Lab: Line Actions" }],
    "menus": { "editor/lineNumber/context": [{ "command": "gutterLab.lineActions" }] }
  }
}
```

The command runs the line's only action, or lets the user pick among several.

## What VS Code cannot match, and why

| Wanted                                   | In VS Code                                                                                                                |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| A click on the gutter icon               | No API reports one; the popup link, the CodeLens and the line number menu stand in                                        |
| A right-click menu on the icon           | Only `editor/lineNumber/context`, which is on the line number and needs a manifest entry                                  |
| A codicon as the gutter image            | `gutterIconPath` takes an image, and an image cannot load the codicon font; a dot stands in, the popup shows the codicon  |
| A font file for a glyph                  | The SVG is an image, which loads no fonts; the font must be installed                                                     |
| A tooltip on the icon alone              | The hover belongs to the line, so it shows over the line's text                                                           |
| Left or right alignment in the gutter    | `gutterIconSize` sizes the icon (`center`, `fit`, `fill`); VS Code places it                                              |
| Text in the gutter                       | No API; `defineGutterText` writes the column at the start of the text area, padded to one width so the code stays aligned |
| A colour square in the gutter            | VS Code draws its colour decorators inline, before the colour's text                                                      |
| A screen reader label on the gutter icon | Gutter images are not read; `label` names the action in the popup, the CodeLens and the pick, which are                   |

## In a web extension

All three use only the editor API, so they work on vscode.dev unchanged. A path icon is read from the extension's
folder, which a web extension serves too; a `{ png }` or path outside it fails to load there and shows nothing.

## Example

`examples/gutter-lab` marks each `TODO` of a Markdown file, writes each line's length in a column, and gives each
`#rrggbb` a square.
