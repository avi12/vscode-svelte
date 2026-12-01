# Theme Lab

A color theme you edit live, a webview of its swatches and a status bar item of its kind
`vscode-svelte install` flags the contributed theme to be watched, so VS Code reloads it whenever its file changes

## Try it

1. Select **Theme Lab Dark** (Preferences: Color Theme), then open **Theme Swatches** in the Explorer
2. Select a swatch: `themes/theme-lab-dark.json` opens with that color's value selected
3. Type another color and save: the theme reloads, and the swatches follow with it, since VS Code rewrites the page's
   `--vscode-*` variables; the page needs no message for it
4. Switch to a light theme: the status bar item (right side) follows `onDidChangeActiveColorTheme`; select it to
   pick another theme
5. Edit a label in `utils/theme-kind-status.ts` and save: the swap shows the new label at once, since `activate` writes
   the item

| File                                  | Holds                                                                 |
| ------------------------------------- | --------------------------------------------------------------------- |
| `themes/theme-lab-dark.json`          | The contributed theme                                                 |
| `utils/theme-kind-status.ts`          | The status bar item                                                   |
| `utils/theme-file.ts`                 | Finding the theme file from the manifest, and revealing a color in it |
| `utils/swatches-view.ts`              | The webview view                                                      |
| `entrypoints/swatches/theme-style.ts` | The theme as the page sees it, re-read on each theme change           |
| `entrypoints/swatches/App.svelte`     | The page                                                              |

`../README.md` explains how to run it
