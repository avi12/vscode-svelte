// A device page: shown in the integrated browser, with no device allowed or asked for, and its host handler
import type { Case } from "#matrix/cases/context.ts";

const APP = `<script lang="ts">
  import { connectHost } from "vscode-svelte/web/page";

  const host = connectHost();
  let reply = $state("none");
  host.onMessage(message => (reply = String(message)));
  setInterval(() => host.postMessage("ping"), 500);
</script>

<p id="device">device-v1</p>
<p id="reply">{reply}</p>
`;

const MAIN = `import { mount } from "svelte";

import App from "./App.svelte";

const target = document.getElementById("app");
if (target) {
  mount(App, { target });
}
`;

const HOST = `import { commands } from "vscode";
import { defineBackground } from "vscode-svelte/entrypoints";
import { createWeb } from "vscode-svelte/web";

const REPLY = "reply-v1";

export default defineBackground({
  async activate(context) {
    const device = await createWeb({ context }).devicePage({ page: "device" });
    context.subscriptions.push(
      device.webview.onDidReceiveMessage(() => void device.webview.postMessage(REPLY)),
      commands.registerCommand("hot.device.show", () => device.show())
    );
  }
});
`;

function textOf(id: string) {
  return `document.getElementById("${id}")?.textContent`;
}

const KEPT = "window.matrixMark";

export const deviceCases: Case[] = [
  {
    change: "device page source",
    async run(context) {
      await context.fixture.write({
        name: "entrypoints/device/App.svelte",
        text: APP
      });
      await context.fixture.write({
        name: "entrypoints/device/main.ts",
        text: MAIN
      });
      await context.fixture.write({
        name: "entrypoints/devicehost.ts",
        text: HOST
      });
      await context.host({
        code: `await vscode.commands.executeCommand("hot.device.show"); return "shown"`,
        expected: "shown"
      });
      await context.device({
        code: textOf("reply"),
        expected: "reply-v1"
      });
      await context.tools.browsers(`${KEPT} = "kept"`);
      await context.fixture.edit({
        name: "entrypoints/device/App.svelte",
        from: "device-v1",
        to: "device-v2"
      });
      await context.device({
        code: textOf("device"),
        expected: "device-v2"
      });
      await context.device({
        code: KEPT,
        expected: "kept"
      });
    }
  },
  {
    change: "device page's host handler",
    async run(context) {
      await context.fixture.edit({
        name: "entrypoints/devicehost.ts",
        from: "reply-v1",
        to: "reply-v2"
      });
      await context.device({
        code: textOf("reply"),
        expected: "reply-v2"
      });
      await context.device({
        code: KEPT,
        expected: "kept"
      });
    }
  }
];
