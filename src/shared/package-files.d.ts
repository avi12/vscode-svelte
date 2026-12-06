// The types of what only vscode-svelte's bundles can import

/** The URL, ending in `/`, of a package's files, copied beside a renderer or preview script. */
declare module "*?folder" {
  export const folder: string;
}
