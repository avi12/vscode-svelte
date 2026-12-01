// The identifiers package.json contributes, which the host modules name through these constants only

/** The commands of `contributes.commands`. */
export const COMMAND = {
  OPEN_PREVIEW: "editorTabs.openPreview"
} as const;

/** The custom editor of `contributes.customEditors`. */
export const PALETTE_EDITOR = "editorTabs.palette";

/** The webview panel's view type. */
export const PREVIEW_PANEL = "editorTabs.preview";

/** The pages: each is `pages/<page>/main.ts`. */
export const PAGE = {
  PALETTE_EDITOR: "palette-editor",
  PREVIEW: "preview"
} as const;
