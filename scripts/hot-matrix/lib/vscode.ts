// A VS Code of the matrix's own: temporary user data and extensions, never the user's, and in portable mode so it
// leaves the shared data folder and the taskbar's jump list alone
import { spawn } from "node:child_process";
import { cp, mkdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { downloadAndUnzipVSCode } from "@vscode/test-electron";

import { isolatedVscode } from "#shared/isolated-vscode.ts";

import { DISPLAY_LANGUAGE, prepareLanguage } from "./language.ts";
import { PROBE } from "./probe.ts";

const PROBE_FOLDER = path.resolve(import.meta.dirname, "..", "probe");
const PROBE_ID = "matrix.hot-matrix-probe-0.0.1";
const CACHE = path.join(homedir(), ".cache", "vscode-svelte", "vscode-test");

const SETTINGS = {
  "update.mode": "none",
  "extensions.autoUpdate": false,
  "extensions.autoCheckUpdates": false,
  "telemetry.telemetryLevel": "off",
  "security.workspace.trust.enabled": false,
  "window.dialogStyle": "custom",
  "files.simpleDialog.enable": true,
  "workbench.startupEditor": "none",
  "chat.disableAIFeatures": true,
  "window.restoreWindows": "none",
  "workbench.tips.enabled": false,
  "extensions.ignoreRecommendations": true,
  // The terminals the cases open start no user profile
  "terminal.integrated.defaultProfile.windows": "Command Prompt"
} as const;

/** The folders of one run, inside `base`. */
export function sandboxIn({ base, workspace }: { base: string; workspace: string }) {
  const { userData, extensions } = isolatedVscode(base);
  return {
    base,
    userData,
    extensions,
    workspace: path.join(base, workspace)
  };
}

interface Sandbox {
  base: string;
  userData: string;
  extensions: string;
  workspace: string;
}

/** Writes the settings and the probe into the sandbox. */
export async function prepare({ userData, extensions, workspace }: Sandbox) {
  const user = path.join(userData, "User");
  await mkdir(user, { recursive: true });
  await mkdir(workspace, { recursive: true });
  await prepareLanguage(userData);
  await writeFile(path.join(user, "settings.json"), JSON.stringify(SETTINGS));
  await cp(PROBE_FOLDER, path.join(extensions, PROBE_ID), { recursive: true });
}

/** Starts VS Code on the workspace; it inherits this process's desktop. */
export async function launch({ sandbox, token, extra = [] }: { sandbox: Sandbox; token: string; extra?: string[] }) {
  const executable = await downloadAndUnzipVSCode({ cachePath: CACHE });
  const { base, workspace } = sandbox;
  const isolated = isolatedVscode(base);
  const portFile = path.join(base, "probe.port");
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith("VSCODE_") && name !== "ELECTRON_RUN_AS_NODE")
  );
  const child = spawn(
    executable,
    [
      ...isolated.args,
      "--remote-debugging-port=0",
      "--disable-updates",
      "--skip-welcome",
      "--skip-release-notes",
      "--disable-workspace-trust",
      `--locale=${DISPLAY_LANGUAGE}`,
      "--new-window",
      `--folder-uri=${pathToFileURL(workspace).href}`,
      // A window on a desktop nobody sees must still run and paint
      "--disable-features=CalculateNativeWinOcclusion",
      "--disable-renderer-backgrounding",
      "--disable-background-timer-throttling",
      "--disable-backgrounding-occluded-windows",
      ...extra
    ],
    {
      stdio: "ignore",
      env: {
        ...env,
        ...isolated.env,
        [PROBE.PORT_FILE_VARIABLE]: portFile,
        [PROBE.TOKEN_VARIABLE]: token
      }
    }
  );
  return {
    child,
    portFile
  };
}
