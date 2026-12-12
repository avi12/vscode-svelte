# Surround Kit

`defineSurround` adds "Surround with <Component>" to the lightbulb and the Refactor menu for a selection in a Svelte file

## Try it

1. Open `samples/Page.svelte` and select the paragraph
2. Press `Ctrl+.` and pick **Surround with Card**: the tags go around it and `import Card from "./Card.svelte"` is
   added to the `<script>`; picking another does not repeat an import that is there
3. In `utils/components.ts`, add a component and save: the action list changes at once

`importFrom` and `isDefaultImport` ask for the import; an extension with its own parser passes `insertImport` to
place it

`../README.md` explains how to run it
