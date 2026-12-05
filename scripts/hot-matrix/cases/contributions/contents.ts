// Contributions of contents, and the files they name
import type { Case } from "#matrix/cases/context.ts";
import { changedFrom, COMPLETIONS, styles, variable } from "#matrix/cases/reads.ts";
import { FIXTURE } from "#matrix/fixtures/ids.ts";
import { svg } from "#matrix/fixtures/page.ts";

import { contributed, declared } from "./shared.ts";

const contents: Case[] = [
  {
    change: "contributes.languages",
    async run(context) {
      await context.fixture.push({
        path: ["contributes", "languages"],
        value: {
          id: "hotlang-v2",
          extensions: [".hot2"]
        }
      });
      await context.host({
        code: "return vscode.languages.getLanguages()",
        expected: "hotlang-v2"
      });
    }
  },
  {
    change: "grammar file",
    async run(context) {
      await context.fixture.write({
        name: "sample.hot",
        text: "word \n"
      });
      const scopes = `const uri = vscode.Uri.file(${JSON.stringify(`${context.fixture.root}/sample.hot`)});
        return vscode.commands.executeCommand("_workbench.captureSyntaxTokens", uri)`;
      await context.host({
        code: scopes,
        expected: "comment.hot"
      });
      await context.fixture.edit({
        name: "assets/grammar.json",
        from: "comment.hot",
        to: "string.hot"
      });
      await context.host({
        code: scopes,
        expected: "string.hot"
      });
    }
  },
  {
    change: "snippet file",
    async run(context) {
      await context.host({
        code: COMPLETIONS,
        expected: "snippet-v1"
      });
      await context.fixture.edit({
        name: "assets/snippets.json",
        from: "snippet-v1",
        to: "snippet-v2"
      });
      await context.host({
        code: COMPLETIONS,
        expected: "snippet-v2"
      });
    }
  },
  {
    change: "contributes.snippets (new entry)",
    async run(context) {
      await context.fixture.write({
        name: "assets/more.json",
        text: `{ "more": { "prefix": "snippet-more", "body": "y" } }\n`
      });
      await context.fixture.push({
        path: ["contributes", "snippets"],
        value: {
          language: FIXTURE.LANGUAGE,
          path: "./assets/more.json"
        }
      });
      await context.host({
        code: COMPLETIONS,
        expected: "snippet-more"
      });
    }
  },
  {
    change: "contributes.colors (default)",
    async run(context) {
      await context.workbench({
        code: variable("--vscode-hot-accent"),
        expected: "#ff0000"
      });
      await context.fixture.set({
        path: ["contributes", "colors", 0, "defaults", "dark"],
        value: "#00ff00"
      });
      await context.workbench({
        code: variable("--vscode-hot-accent"),
        expected: "#00ff00"
      });
    }
  },
  declared({
    change: "contributes.icons",
    key: "icons",
    path: ["contributes", "icons"],
    value: {
      "hot-icon": {
        description: "icon-v2",
        default: "add"
      }
    }
  }),
  {
    change: "view container icon file",
    async run(context) {
      const urls = styles("/url\\([^)]*box\\.svg[^)]*\\)/g");
      const before = await context.tools.workbench(urls);
      await context.fixture.write({
        name: "assets/box.svg",
        text: svg("green")
      });
      await context.workbench({
        code: changedFrom({
          code: urls,
          before
        }),
        expected: "changed"
      });
    }
  },
  {
    change: "package.nls translation",
    async run(context) {
      await context.fixture.edit({
        name: "package.nls.json",
        from: "described-v1",
        to: "described-v2"
      });
      await context.host({
        code: `${contributed("configuration")}.map(found => found.properties["hot.greeting"].description)`,
        expected: "described-v2"
      });
    }
  },
  declared({
    change: "contributes.taskDefinitions",
    key: "taskDefinitions",
    path: ["contributes", "taskDefinitions", 0, "required"],
    value: ["task-v2"]
  }),
  declared({
    change: "contributes.jsonValidation",
    key: "jsonValidation",
    path: ["contributes", "jsonValidation", 0, "fileMatch"],
    value: "hot-v2.json"
  }),
  declared({
    change: "contributes.walkthroughs",
    key: "walkthroughs",
    path: ["contributes", "walkthroughs", 0, "title"],
    value: "Walk-v2"
  })
];

export const contentCases = contents;
