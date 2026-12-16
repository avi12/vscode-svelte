// The script VS Code runs when the extension is uninstalled (`"vscode:uninstall": "node ./out/uninstall-url.cjs"`), at
// the next start of VS Code. It has no VS Code API, so it reads the file `setUninstallURL` wrote to the extension's
// global storage folder under the user data of each VS Code it knows, and opens the URL with the system's opener
import { UNINSTALL_FILE } from "./uninstall-url.ts";

/** The name of the script in the extension's `out` folder. */
export const UNINSTALL_SCRIPT_FILE = "uninstall-url.cjs";

/** The script as plain CommonJS, which needs nothing the extension ships. */
export const UNINSTALL_SCRIPT = String.raw`"use strict";
// Written by vscode-svelte: opens the URL the extension gave to runtime.setUninstallURL
const { spawn } = require("node:child_process");
const { readFileSync } = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const FILE = ${JSON.stringify(UNINSTALL_FILE)};
const PRODUCTS = ["Code", "Code - Insiders", "VSCodium"];

function userDataFolders() {
  const env = process.env;
  const home = os.homedir();
  const config =
    process.platform === "win32"
      ? env.APPDATA
      : process.platform === "darwin"
        ? path.join(home, "Library", "Application Support")
        : env.XDG_CONFIG_HOME || path.join(home, ".config");
  const own = (env.VSCODE_SVELTE_USER_DATA || "").split(path.delimiter).filter(Boolean);
  const portable = env.VSCODE_PORTABLE ? [path.join(env.VSCODE_PORTABLE, "user-data")] : [];
  return [...own, ...portable, ...PRODUCTS.map(product => path.join(config || home, product))];
}

function storageName() {
  const { publisher, name } = require(path.join(__dirname, "..", "package.json"));
  return (publisher + "." + name).toLowerCase();
}

function readUrl(folder, name) {
  try {
    const { url } = JSON.parse(readFileSync(path.join(folder, "User", "globalStorage", name, FILE), "utf8"));
    return typeof url === "string" && /^https?:\/\//u.test(url) ? url : undefined;
  } catch {
    return undefined;
  }
}

function open(url) {
  const custom = process.env.VSCODE_SVELTE_OPENER;
  // A Node script, for tests to stand in for the system's opener
  const [program, ...args] = custom
    ? [process.execPath, custom]
    : process.platform === "win32"
      ? ["rundll32", "url.dll,FileProtocolHandler"]
      : [process.platform === "darwin" ? "open" : "xdg-open"];
  spawn(program, [...args, url], { detached: true, stdio: "ignore" }).on("error", () => {}).unref();
}

const name = storageName();
const url = userDataFolders().map(folder => readUrl(folder, name)).find(Boolean);
if (url) {
  open(url);
}
`;
