# Editor Tabs

Two Svelte pages in editor tabs that share components: a custom text editor for `*.palette.json` files
(`registerCustomEditorProvider`) and a webview panel previewing the palette last focused
The text document is the only source of truth, so undo, redo, save and a text editor beside the page all work

## Try it

1. Open `samples/brand.palette.json`: the palette editor opens in place of the text editor
2. Change a color, then press Undo: the page follows the document
3. Select the preview button in the editor's title bar (`Editor Tabs: Open Preview`): the preview opens beside
4. Run **View: Reopen Editor With** > Text Editor on the file and break its JSON: both pages say so
5. In `utils/palette-document.ts`, change `path.basename(document.uri.fsPath)` to `document.uri.fsPath` and save: the
   host swaps, the preview tab closes and opens again, and both pages show the full path
6. In `components/Swatch.svelte`, change `border-radius: 2px` to `border-radius: 50%` and save: Svelte's hot
   update restyles the swatches of both pages in place

| File                                                  | Holds                                                     |
| ----------------------------------------------------- | --------------------------------------------------------- |
| `utils/palette-editor.ts`                             | The custom text editor                                    |
| `utils/preview-panel.ts`                              | The webview panel, reopened after a host swap             |
| `utils/palette-document.ts`                           | Reading and writing the document as a palette             |
| `utils/active-palette.ts`                             | Which palette the preview follows                         |
| `utils/messages.ts`                                   | The message names and limits                              |
| `utils/protocol.ts`                                   | The palette and message schemas and guards                |
| `components/`                                         | What both pages share: mounting, the frame and the swatch |
| `entrypoints/palette-editor/`, `entrypoints/preview/` | The two pages                                             |

`../README.md` explains how to run it
