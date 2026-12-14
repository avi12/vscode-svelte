import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const PIN = /^([a-z0-9_-]+)\s*=\s*(?:"=([^"]+)"|\{[^}]*version\s*=\s*"=([^"]+)")/gmu;

/** The exact pins (`"=1.2.3"`) of a Cargo manifest, by crate name. */
export function exactPins(manifest: string) {
  const pins = new Map<string, string>();
  for (const [, name, plain, inTable] of manifest.matchAll(PIN)) {
    const version = plain ?? inTable;
    if (name !== undefined && version !== undefined) {
      pins.set(name, version);
    }
  }

  return pins;
}

/**
 * The crates both manifests pin exactly, at different versions. The sibling's `hot-core` is a path dependency, so its
 * pins decide what resolves here: a second pin that differs fails Cargo's resolution, at release time.
 *
 * @example
 * pinDrift({ own: 'tokio = "=1.0.0"', sibling: 'tokio = "=1.0.1"' }); // ["tokio: =1.0.0 here, =1.0.1 in intellij-svelte"]
 */
export function pinDrift({ own, sibling }: { own: string; sibling: string }) {
  const siblingPins = exactPins(sibling);
  return [...exactPins(own)].flatMap(([name, version]) => {
    const theirs = siblingPins.get(name);
    return theirs === undefined || theirs === version
      ? []
      : [`${name}: =${version} here, =${theirs} in intellij-svelte`];
  });
}

if (import.meta.main) {
  const sibling = path.resolve(import.meta.dirname, "../../../intellij-svelte/Cargo.toml");
  if (!existsSync(sibling)) {
    throw new Error(`No ${sibling}: intellij-svelte must be checked out beside this repository`);
  }

  const drift = pinDrift({
    own: readFileSync(path.resolve(import.meta.dirname, "../../tooling/Cargo.toml"), "utf8"),
    sibling: readFileSync(sibling, "utf8")
  });
  if (drift.length > 0) {
    console.error(
      `tooling/Cargo.toml pins differ from intellij-svelte's, whose hot-core it builds:\n${drift.join("\n")}`
    );
    process.exitCode = 1;
  }
}
