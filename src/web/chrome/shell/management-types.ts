// What `chrome.management` names: how an extension was installed, what happened to one, and one in Chrome's shape
import * as z from "zod";

/** `chrome.management.ExtensionInstallType`; VS Code has no administrator or sideload installs. */
export const ExtensionInstallType = {
  ADMIN: "admin",
  DEVELOPMENT: "development",
  NORMAL: "normal",
  SIDELOAD: "sideload",
  OTHER: "other"
} as const;
/** One of the install types. */
export type ExtensionInstallType = (typeof ExtensionInstallType)[keyof typeof ExtensionInstallType];

/** What the editor's list of extensions can tell happened to one. */
export const PluginChange = {
  INSTALLED: "installed",
  UNINSTALLED: "uninstalled",
  ENABLED: "enabled",
  DISABLED: "disabled"
} as const;
/** One of the changes. */
export type PluginChange = (typeof PluginChange)[keyof typeof PluginChange];

/** What an extension's `package.json` says of it, defaulted where it may be silent. */
export const extensionManifestSchema = z.looseObject({
  name: z.string().default(""),
  displayName: z.string().optional(),
  description: z.string().default(""),
  version: z.string().default(""),
  publisher: z.string().default(""),
  isBuiltin: z.boolean().default(false)
});

/** One extension in `chrome.management`'s shape, with the publisher as `vendor`. */
const extensionInfoSchema = z.object({
  id: z.string(),
  name: z.string(),
  shortName: z.string(),
  description: z.string(),
  version: z.string(),
  enabled: z.boolean(),
  type: z.literal("extension"),
  installType: z.enum(Object.values(ExtensionInstallType)),
  vendor: z.string()
});
/** The shape of one extension. */
export type ExtensionInfo = z.infer<typeof extensionInfoSchema>;
