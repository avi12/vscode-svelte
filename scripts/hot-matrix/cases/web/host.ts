// Edits of code that uses `vscode-svelte/web`: its listeners, a pending alarm and a running download
import { readFile } from "node:fs/promises";
import path from "node:path";

import type { Case, Context } from "#matrix/cases/context.ts";
import { marked } from "#matrix/cases/reads.ts";
import { HOLD } from "#matrix/cases/server.ts";
import { until } from "#matrix/lib/wait.ts";

const ENTRY = "entrypoints/webapis.ts";
const DOWNLOADED = "downloaded.txt";
const DOWNLOAD_PATH = "/download";
/** Long enough for an edit to be applied while the alarm or the download is pending. */
const PENDING_MILLISECONDS = 12_000;

const MODULE = `import { commands } from "vscode";
import { defineBackground } from "vscode-svelte/entrypoints";
import { createWeb } from "vscode-svelte/web";

import { mark } from "@/utils/trace.ts";

const VERSION = "web-v1";

export default defineBackground({
  activate(context) {
    const { chrome } = createWeb({ context, downloads: { location: "workspace" } });
    mark("web", VERSION);
    chrome.alarms.onAlarm.addListener(() => mark("alarm", VERSION));
    chrome.tabs.onCreated.addListener(() => mark("tab", VERSION));
    chrome.downloads.onChanged.addListener(({ state }) => state && mark("download", VERSION + " " + state.current));
    context.subscriptions.push(
      commands.registerCommand("hot.web.alarm", () => chrome.alarms.create("hot", { when: Date.now() + ${PENDING_MILLISECONDS} })),
      commands.registerCommand("hot.web.download", (url: string) => chrome.downloads.download({ url, filename: "${DOWNLOADED}" }))
    );
  }
});
`;

/** Writes the entrypoint once, then bumps its version; returns the new one once it runs. */
async function edited({ context, from, to }: { context: Context; from: string; to: string }) {
  await context.fixture.edit({
    name: ENTRY,
    from,
    to
  });
  await context.host({
    code: marked("web"),
    expected: to
  });
}

export const webHostCases: Case[] = [
  {
    change: "vscode-svelte/web listener (chrome.tabs.onCreated)",
    async run(context) {
      await context.fixture.write({
        name: ENTRY,
        text: MODULE
      });
      await context.host({
        code: marked("web"),
        expected: "web-v1"
      });
      await edited({
        context,
        from: "web-v1",
        to: "web-v2"
      });
      await context.host({
        code: `await vscode.window.showTextDocument(await vscode.workspace.openTextDocument({ content: "tab" }), { preview: false });
          ${marked("tab")}`,
        expected: "web-v2"
      });
    }
  },
  {
    change: "vscode-svelte/web alarm pending over an edit",
    async run(context) {
      await context.ask(`await vscode.commands.executeCommand("hot.web.alarm")`);
      await edited({
        context,
        from: "web-v2",
        to: "web-v3"
      });
      await context.host({
        code: marked("alarm"),
        expected: "web-v3"
      });
    }
  },
  {
    change: "vscode-svelte/web download running over an edit",
    async run(context) {
      const url = `${context.server.origin}${DOWNLOAD_PATH}?${HOLD}=${PENDING_MILLISECONDS}`;
      await context.ask(`await vscode.commands.executeCommand("hot.web.download", "${url}")`);
      await edited({
        context,
        from: "web-v3",
        to: "web-v4"
      });
      await context.host({
        code: marked("download"),
        expected: "web-v4 complete"
      });
      await until({
        read: async () => [
          await readFile(path.join(context.fixture.root, DOWNLOADED), "utf8"),
          context.server.hits(DOWNLOAD_PATH)
        ],
        isMet: ([text, hits]) => text === "first last" && hits === 1
      });
    }
  }
];
