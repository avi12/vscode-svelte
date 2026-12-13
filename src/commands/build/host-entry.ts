import { fileURLToPath } from "node:url";

import type { Plugin } from "vite";

import type { HostEntrypoint } from "#runtime/entrypoints/discover.ts";

/** The generated module the host bundle starts from. */
export const HOST_ENTRY_ID = "virtual:vscode-svelte/extension";
/** The prefix by which Rollup plugins mark a module that is not a file. */
const RESOLVED_ID = `\0${HOST_ENTRY_ID}`;
const LIFECYCLE = fileURLToPath(new URL("../../runtime/entrypoints/lifecycle.ts", import.meta.url));

/** A file as an import specifier. */
function specifierOf(file: string) {
  return JSON.stringify(file.replaceAll("\\", "/"));
}

/**
 * VS Code's `activate` and `deactivate` over the host entrypoints, each imported when it activates, so one that throws
 * while loading does not stop the others.
 */
export function hostEntryPlugin({
  entrypoints,
  implicitDocs
}: {
  entrypoints: readonly HostEntrypoint[];
  /** What the built extension documents by itself: the CSS keywords, the HTML attributes. */
  implicitDocs: {
    cssKeywords: boolean;
    htmlAttributes: boolean;
  };
}) {
  const loaders = entrypoints.map(
    ({ name, file }) => `{ name: ${JSON.stringify(name)}, load: () => import(${specifierOf(file)}) }`
  );
  const source = [
    'import * as vscode from "vscode";',
    `import * as lifecycle from ${specifierOf(LIFECYCLE)};`,
    "export const { activate, deactivate } = lifecycle.createExtension({",
    "  vscode,",
    `  entrypoints: [${loaders.join(", ")}],`,
    `  implicitDocs: ${JSON.stringify(implicitDocs)}`,
    "});",
    ""
  ].join("\n");
  return {
    name: "vscode-svelte:host-entry",
    resolveId: id => (id === HOST_ENTRY_ID ? RESOLVED_ID : undefined),
    load: id => (id === RESOLVED_ID ? source : undefined)
  } satisfies Plugin;
}
