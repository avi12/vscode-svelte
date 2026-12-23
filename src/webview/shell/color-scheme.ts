// Which color scheme a page has. VS Code marks the body of a page with the theme but leaves the scheme light, so
// `light-dark()`, the system colors and the browser's own controls would be light in a dark theme

/** VS Code gives a light high contrast theme both of the high contrast classes. */
const DARK_THEMES = ".vscode-dark,.vscode-high-contrast:not(.vscode-high-contrast-light)";

/**
 * The shell's style that has the scheme follow the theme, as it changes too. It is on the body, not on the root: a
 * dark root paints the page opaque, and a view in the side bar would lose VS Code's background. Its layer is the first
 * one of the page, so any rule of the extension's wins.
 */
export const COLOR_SCHEME_STYLE = `<style>@layer vscode-svelte-shell{body{color-scheme:light}body:is(${DARK_THEMES}){color-scheme:dark}}</style>`;
