# Notebook Lab

A notebook and a read-only custom editor declared in code, plus one entrypoint for each extension host

## Try it

1. Open `samples/sums.calc` and run its cells
2. On `samples/stars.csv`, choose "Reopen Editor With..." and then "CSV Size"
3. In `entrypoints/calc-controller.ts`, change the `= ` before the total, save and run a cell again: the new code answers
4. In `entrypoints/csv-viewer.ts`, change `displayName`: `package.json` follows, and no window reloads
5. The status bar names the system (`host-info.node.ts`); under `bun run dev --web` it names the web host
   (`host-info.web.ts`) instead

`contributes.notebooks` and `contributes.customEditors` in `package.json` are written from the `notebook` and `editor`
fields of the entrypoints

`../README.md` explains how to run it
