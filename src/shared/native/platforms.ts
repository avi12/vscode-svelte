// `platforms.json` is the one list of the published platforms and binaries, which `vscode-scaffold` reads too
import distribution from "./platforms.json" with { type: "json" };

/** A binary's file name on `platform`: Windows names its executables `.exe`. */
export function executableName({ name, platform }: { name: string; platform: string }) {
  return platform === "win32" ? `${name}.exe` : name;
}

/** Every published platform, as `<platform>-<arch>`. */
export const PLATFORM_TARGETS = distribution.platforms.map(({ platform, arch }) => `${platform}-${arch}`);

/** The file of each optional Node addon in the platform package's binary folder, by the name its helper asks for. */
export const ADDON_FILES = Object.fromEntries(
  Object.entries(distribution.addons).map(([name, { file }]) => [name, file])
);
