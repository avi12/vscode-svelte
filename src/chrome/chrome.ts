// `vscode-svelte/chrome`: `chrome.*` over VS Code for an extension host (pages: `vscode-svelte/chrome/page`)
export { createChrome } from "#chrome/host/create.ts";
export type { ChromeOptions } from "#chrome/host/create.ts";
export type { HostChrome } from "#chrome/host/on.ts";
export { serveChromePage } from "#chrome/host/serve.ts";
export type { ChromeAllowance } from "#chrome/shared/protocol.ts";
export type { ChromeI18nOptions } from "#chrome/shared/i18n.ts";
