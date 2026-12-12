import type { Shipped } from "./externals/shipment.ts";

/** What {@link webPlatformWarnings} reads. */
interface WebPlatformWarnings {
  /** Whether the manifest names a `browser` entry, so a web bundle was written. */
  hasWebBundle: boolean;
  /** What the Node bundles ship. */
  shipped: readonly Shipped[];
}

/**
 * The build warning for an extension that has a `browser` entry while its Node bundle ships packages with platform-specific
 * files: the web worker cannot load them, so code that reaches them must stay out of the web bundle or fall back.
 */
export function webPlatformWarnings({ hasWebBundle, shipped }: WebPlatformWarnings) {
  const names = shipped.filter(({ isPlatformSpecific }) => isPlatformSpecific).flatMap(({ names: found }) => found);
  if (!hasWebBundle || names.length === 0) {
    return [];
  }

  return [
    `\`browser\` is set, but the Node bundle ships platform-specific packages (${names.join(", ")}): a web worker cannot load native files, ` +
      "so keep what imports them in `<name>.node.ts` entrypoints and give the web host a fallback in a `<name>.web.ts` one"
  ];
}
