# Link Resolver

`resolveDocLinks` (`vscode-svelte/doc-links`) is the one resolver the symbol docs footer uses: the verified MDN page or
anchor of a CSS, HTML or JS symbol, then the pages a plugin supplies. `resolveDocLink` answers the single best link,
`withDocReferences` adds the same links to a generated `css.customData` file

## Try it

1. Open `samples/styles.css` and hover `display`: its MDN page
2. Hover `--brush-size`: no MDN page, so only this example's own page
3. In `utils/links.ts`, add a page for another property and save: the next hover has it

`../README.md` explains how to run it
