/** The scope of the packages that carry the prebuilt Rust binaries. */
const PLATFORM_SCOPE = "@vscode-svelte";

/** The platforms the binaries are built for, each with the Rust target the release builds it on. */
export const PLATFORMS = [
  {
    platform: "win32",
    arch: "x64",
    rustTarget: "x86_64-pc-windows-msvc"
  },
  {
    platform: "win32",
    arch: "arm64",
    rustTarget: "aarch64-pc-windows-msvc"
  },
  {
    platform: "darwin",
    arch: "x64",
    rustTarget: "x86_64-apple-darwin"
  },
  {
    platform: "darwin",
    arch: "arm64",
    rustTarget: "aarch64-apple-darwin"
  },
  {
    platform: "linux",
    arch: "x64",
    rustTarget: "x86_64-unknown-linux-gnu"
  },
  {
    platform: "linux",
    arch: "arm64",
    rustTarget: "aarch64-unknown-linux-gnu"
  }
] as const;

/** The folder of a platform package that holds the binaries. */
export const PLATFORM_BINARY_FOLDER = "bin";

/** The name of the optional package that carries the binaries of one platform. */
export function platformPackageName({ platform, arch }: { platform: string; arch: string }) {
  return `${PLATFORM_SCOPE}/bin-${platform}-${arch}`;
}

/** A binary's file name on `platform`: Windows names its executables `.exe`. */
export function executableName({ name, platform }: { name: string; platform: string }) {
  return platform === "win32" ? `${name}.exe` : name;
}
