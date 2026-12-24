// What `dev` tells the pages' transform, which runs in a process of `vscode-web`, through that process's environment
import * as z from "zod/mini";

/** The variable the pages' server is started with, which holds {@link PagesSettings} as JSON. */
export const PAGES_SETTINGS = "VSCODE_SVELTE_PAGES";

const settingsSchema = z.object({
  /** The extension folder, whose Vite runs. */
  root: z.string(),
  /** The pages' folder, the root of their Vite config. */
  folder: z.string(),
  /** vscode-svelte's folder. */
  packageFolder: z.string(),
  /** The pages' Vite config, where there is one. */
  configFile: z.optional(z.string()),
  /** Whether that config has plugins of its own, which see every script. */
  hasPlugins: z.boolean(),
  /** What it defines, as expressions. */
  defines: z.record(z.string(), z.string()),
  /**
   * Whether the project wants what an older VS Code lacks of JavaScript added. A server that was started before this
   * was among its settings takes an edit of this file too.
   */
  polyfills: z._default(z.boolean(), true),
  /** Whether `@/` is the extension folder in every module, as `build` has it. */
  isRootAliased: z.boolean()
});

/** The settings this process was started with. */
export function settings() {
  return settingsSchema.parse(JSON.parse(process.env[PAGES_SETTINGS] ?? "{}"));
}
