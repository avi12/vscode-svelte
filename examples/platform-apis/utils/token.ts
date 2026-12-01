import { commands, Disposable, StatusBarAlignment, window } from "vscode";
import type { SecretStorage } from "vscode";

import { COMMAND, TOKEN_ITEM } from "./ids.ts";

/** The secret's key in the extension's own secret storage. */
const TOKEN_KEY = "token";

/**
 * A token in `context.secrets`, which VS Code keeps encrypted with the operating system's help. The status bar says
 * only whether one is stored.
 */
export function createToken(secrets: SecretStorage) {
  const item = window.createStatusBarItem(TOKEN_ITEM, StatusBarAlignment.Right, 0);
  item.name = "Platform APIs Token";

  async function update() {
    const isStored = (await secrets.get(TOKEN_KEY)) !== undefined;
    item.text = isStored ? "$(lock) Token stored" : "$(unlock) No token";
    item.command = isStored ? COMMAND.FORGET_TOKEN : COMMAND.STORE_TOKEN;
    item.tooltip = isStored ? "Forget the token" : "Store a token";
    item.show();
  }

  async function store() {
    const token = await window.showInputBox({
      prompt: "Any text; it stays on this machine",
      password: true
    });
    if (token === undefined || token === "") {
      return;
    }

    await secrets.store(TOKEN_KEY, token);
  }

  void update();
  return Disposable.from(
    item,
    secrets.onDidChange(({ key }) => {
      if (key !== TOKEN_KEY) {
        return;
      }

      void update();
    }),
    commands.registerCommand(COMMAND.STORE_TOKEN, store),
    commands.registerCommand(COMMAND.FORGET_TOKEN, () => secrets.delete(TOKEN_KEY))
  );
}
