// A translation bundle edited while the extension runs, in a display language other than English
import type { Case } from "#matrix/cases/context.ts";
import { DISPLAY_LANGUAGE } from "#matrix/lib/language.ts";

const NAME = "entrypoints/words.ts";
const FOLDER = "l10n";
const BUNDLE = `${FOLDER}/bundle.l10n.${DISPLAY_LANGUAGE}.json`;
const COMMAND_ID = "hot.words";

const SOURCE = `import { env, l10n } from "vscode";
import { defineCommand } from "vscode-svelte/entrypoints";

export default defineCommand({
  command: "${COMMAND_ID}",
  callback: () => env.language + " " + l10n.t("hot {0}", "word")
});
`;

const READ = `return vscode.commands.executeCommand("${COMMAND_ID}")`;

export const l10nCases: Case[] = [
  {
    change: "l10n bundle of the display language",
    isRestartingAll: true,
    async run(context) {
      await context.fixture.write({
        name: BUNDLE,
        text: `{ "hot {0}": "l10n-v1 {0}" }\n`
      });
      await context.fixture.set({
        path: [FOLDER],
        value: `./${FOLDER}`
      });
      await context.fixture.write({
        name: NAME,
        text: SOURCE
      });
      await context.host({
        code: READ,
        expected: `${DISPLAY_LANGUAGE} l10n-v1 word`
      });
      await context.fixture.edit({
        name: BUNDLE,
        from: "l10n-v1",
        to: "l10n-v2"
      });
      await context.host({
        code: READ,
        expected: `${DISPLAY_LANGUAGE} l10n-v2 word`
      });
      await context.fixture.remove(NAME);
      await context.fixture.set({
        path: [FOLDER],
        value: undefined
      });
      await context.fixture.remove(BUNDLE);
    }
  }
];
