// The platform and architecture, by Node's names, in either extension host
export const Platform = {
  WINDOWS: "win32",
  MAC: "darwin",
  LINUX: "linux"
} as const;

const AGENTS = [
  [Platform.WINDOWS, /windows/iu],
  [Platform.MAC, /mac ?os|macintosh/iu],
  [Platform.LINUX, /linux/iu]
] as const;

/** Node's name of the platform; in a web worker, what the browser's user agent says. */
export function platformName() {
  const own = globalThis.process?.platform;
  return own ?? AGENTS.find(([, pattern]) => pattern.test(globalThis.navigator.userAgent))?.[0];
}

/** Node's name of the architecture; a web worker does not say. */
export function archName() {
  return globalThis.process?.arch;
}
