// How a VS Code of our own is started, so it reads and writes nothing of the user's
import path from "node:path";

/**
 * The arguments and environment that keep a VS Code inside `profile`, which must exist: its user data, extensions and
 * shared data. Portable mode, which VS Code leaves unless the folder is there, holds the rest, such as `argv.json`.
 * Portable mode takes its user data from `user-data` there, so that folder is not a choice.
 */
export function isolatedVscode(profile: string) {
  const userData = path.join(profile, "user-data");
  const extensions = path.join(profile, "extensions");
  return {
    userData,
    extensions,
    args: [
      `--user-data-dir=${userData}`,
      `--extensions-dir=${extensions}`,
      `--shared-data-dir=${path.join(profile, "shared-data")}`
    ],
    env: {
      VSCODE_PORTABLE: profile
    }
  };
}
