// The names of a built TypeScript server plugin, which the build, the packaging and the manifest read
/** What tsserver resolves, in a plugin's `node_modules/<name>` folder. */
export const PluginFile = {
  ENTRY: "index.js",
  MANIFEST: "package.json",
  /** The implementation `dev` swaps under the entry. */
  IMPLEMENTATION: "impl.cjs"
} as const;

/** The key by which a plugin folder's manifest says a build wrote it, which is the only kind it overwrites. */
export const PLUGIN_MARKER = "vscodeSvelte";

/** The manifest of a plugin's folder; CommonJS whatever the extension's own `type` says. */
export function pluginManifest(name: string) {
  const manifest = {
    name,
    private: true,
    type: "commonjs",
    main: PluginFile.ENTRY,
    [PLUGIN_MARKER]: true
  };
  return `${JSON.stringify(manifest)}\n`;
}
