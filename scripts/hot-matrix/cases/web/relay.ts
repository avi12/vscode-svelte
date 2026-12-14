// Requests that are in flight while their code is edited, which the relay holds for the next version
import type { Case } from "#matrix/cases/context.ts";
import { marked } from "#matrix/cases/reads.ts";
import { GATE, HOLD } from "#matrix/cases/server.ts";
import { until } from "#matrix/lib/wait.ts";

const HELD_MILLISECONDS = 12_000;

const BARE = `import { defineBackground } from "vscode-svelte/entrypoints";

import { mark } from "@/utils/trace.ts";

const VERSION = "bare-v1";

export default defineBackground({
  async activate() {
    mark("bareStarted", VERSION);
    const url = (globalThis as { hotBareUrl?: string }).hotBareUrl;
    if (url) {
      void fetch(url)
        .then(response => response.text())
        .then(text => mark("bare " + VERSION, text));
    }
  }
});
`;

const REQUEST = `import { defineRequest } from "vscode-svelte/entrypoints";

import { mark } from "@/utils/trace.ts";

export default defineRequest({
  id: "hot.held",
  async onResponse({ response }) {
    mark("held", "held-v1 " + (await response.text()));
  }
});
`;

const SEND = `import { commands } from "vscode";
import { defineBackground } from "vscode-svelte/entrypoints";

import held from "./held.ts";

export default defineBackground({
  activate({ subscriptions }) {
    subscriptions.push(commands.registerCommand("hot.held.send", (input: string) => void held.send({ input })));
  }
});
`;

export const relayCases: Case[] = [
  {
    change: "bare fetch in flight over an edit of its module",
    async run(context) {
      const path = "/bare";
      const url = `${context.server.origin}${path}?${HOLD}=${HELD_MILLISECONDS}`;
      await context.ask(`globalThis.hotBareUrl = "${url}"`);
      await context.fixture.write({
        name: "entrypoints/bare.ts",
        text: BARE
      });
      await until({
        read: async () => context.server.hits(path),
        isMet: hits => hits === 1
      });
      await context.fixture.edit({
        name: "entrypoints/bare.ts",
        from: "bare-v1",
        to: "bare-v2"
      });
      await context.host({
        code: marked("bare bare-v2"),
        expected: "first last"
      });
      await until({
        read: async () => context.server.hits(path),
        isMet: hits => hits === 1
      });
      await context.ask("delete globalThis.hotBareUrl");
    }
  },
  {
    change: "defineRequest handler edited while its request is in flight",
    async run(context) {
      await context.fixture.write({
        name: "entrypoints/held.ts",
        text: REQUEST
      });
      await context.fixture.write({
        name: "entrypoints/heldsend.ts",
        text: SEND
      });
      const path = "/held";
      const url = `${context.server.origin}${path}?${GATE}`;
      await context.host({
        code: `await vscode.commands.executeCommand("hot.held.send", "${url}"); return "sent"`,
        expected: "sent"
      });
      await until({
        read: async () => context.server.hits(path),
        isMet: hits => hits === 1
      });
      async function swaps() {
        return (await context.log()).match(/Swapped [^\n]*held\.ts/gu)?.length ?? 0;
      }
      const before = await swaps();
      await context.fixture.edit({
        name: "entrypoints/held.ts",
        from: "held-v1",
        to: "held-v2"
      });
      // Answered only once the new version runs, so the old one never gets the response
      await until({
        read: swaps,
        isMet: seen => Number(seen) > before
      });
      context.server.release(path);
      await context.host({
        code: marked("held"),
        expected: "held-v2 body"
      });
    }
  }
];
