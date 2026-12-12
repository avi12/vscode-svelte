# Quick Docs

`defineSymbolDocs` documents the symbols a library adds: one `SymbolDoc` each, shown by the hover and by the
documentation of the completion row. `url` and `label` end the popup with a link; a CSS property's MDN page is added
by `vscode-svelte/doc-links`

## Try it

1. Open `samples/page.svelte` and hover `Card`, `variant`, `outlined` and `--card-gap`
2. Hover `glyph`: nothing lists it, so `propType` names its type and `typeResolvers` documents that
3. Complete a value of `variant`, or a tag: the Svelte server's row gets the doc (`enrichSvelte`), not a second row
4. In `utils/docs.ts`, change a description and save: the next hover shows it

`../README.md` explains how to run it
