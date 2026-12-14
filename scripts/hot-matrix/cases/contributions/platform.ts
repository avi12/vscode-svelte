// Contributions of platform features, and what the running code reads of its manifest
import type { Case } from "#matrix/cases/context.ts";
import { FIXTURE } from "#matrix/fixtures/ids.ts";

import { contributed, declared } from "./shared.ts";

const AUTH = `import { EventEmitter } from "vscode";
import { defineAuthenticationProvider } from "vscode-svelte/entrypoints";

export default defineAuthenticationProvider({
  id: "hot-auth-new",
  label: "New",
  createProvider: () => ({
    onDidChangeSessions: new EventEmitter().event,
    getSessions: async () => [],
    createSession: async () => ({ id: "s", accessToken: "t", account: { id: "a", label: "a" }, scopes: [] }),
    removeSession: async () => {}
  })
});
`;

const TOOL = `import { LanguageModelTextPart, LanguageModelToolResult } from "vscode";
import { defineLanguageModelTool } from "vscode-svelte/entrypoints";

export default defineLanguageModelTool({
  name: "hot_tool",
  createTool: () => ({ invoke: () => new LanguageModelToolResult([new LanguageModelTextPart("tool-v1")]) })
});
`;

const platform: Case[] = [
  {
    change: "contributes.authentication (new, and its code)",
    async run(context) {
      await context.fixture.push({
        path: ["contributes", "authentication"],
        value: {
          id: "hot-auth-new",
          label: "New"
        }
      });
      await context.fixture.write({
        name: "entrypoints/auth.ts",
        text: AUTH
      });
      await context.host({
        code: `return (await vscode.authentication.getAccounts("hot-auth-new")).length === 0 ? "provider" : "accounts"`,
        expected: "provider"
      });
    }
  },
  {
    change: "contributes.languageModelTools (new, and its code)",
    async run(context) {
      await context.fixture.set({
        path: ["contributes", "languageModelTools"],
        value: [
          {
            name: "hot_tool",
            displayName: "Hot tool",
            modelDescription: "echo",
            inputSchema: {
              type: "object"
            }
          }
        ]
      });
      await context.fixture.write({
        name: "entrypoints/tool.ts",
        text: TOOL
      });
      await context.host({
        code: "return vscode.lm.tools.map(tool => tool.name)",
        expected: "hot_tool"
      });
    }
  },
  declared({
    change: "contributes.chatParticipants (new)",
    key: "chatParticipants",
    path: ["contributes", "chatParticipants"],
    value: [
      {
        id: "hot.chat",
        name: "hotchat",
        description: "chat-v2"
      }
    ]
  }),
  {
    change: "contribution removed",
    async run(context) {
      await context.fixture.pop(["contributes", "commands"]);
      await context.host({
        code: `const all = await (async () => { ${contributed("commands")} })();
          return all.some(found => found.command === "hot.new") ? "listed" : "gone"`,
        expected: "gone"
      });
    }
  },
  {
    change: "context.extension.packageJSON",
    async run(context) {
      await context.fixture.write({
        name: "entrypoints/manifest.ts",
        text: `import { defineBackground } from "vscode-svelte/entrypoints";

import { trace } from "@/utils/trace.ts";

export default defineBackground({
  activate({ extension }) {
    trace("manifest")["title"] = extension.packageJSON.contributes.commands[0].title;
  }
});
`
      });
      await context.host({
        code: "return globalThis.hotFixture.title",
        expected: "Renamed-v2"
      });
    }
  },
  {
    change: "manifest displayName (the extension's own identity)",
    async run(context) {
      await context.fixture.set({
        path: ["displayName"],
        value: "Hot fixture-v2"
      });
      await context.host({
        code: `return vscode.extensions.getExtension("${FIXTURE.ID}").packageJSON.displayName`,
        expected: "-v2"
      });
    }
  }
];

export const platformCases = platform;
