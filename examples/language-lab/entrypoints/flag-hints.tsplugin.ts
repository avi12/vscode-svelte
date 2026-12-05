// The application's TypeScript, which reads the flags, completes the known ones
import { defineTypeScriptPlugin } from "vscode-svelte/typescript-plugin";

import { KNOWN_FLAGS } from "@/utils/flags.ts";

export default defineTypeScriptPlugin({
  create: ({ info, typescript }) => ({
    getCompletionsAtPosition(...parameters) {
      const prior = info.languageService.getCompletionsAtPosition(...parameters);
      // Beside TypeScript's own, only where a name is being typed in a string
      if (!prior?.entries.every(entry => entry.kind === typescript.ScriptElementKind.string)) {
        return prior;
      }

      const flags = [...KNOWN_FLAGS.keys()].map(name => ({
        name,
        kind: typescript.ScriptElementKind.string,
        sortText: name
      }));
      return {
        ...prior,
        entries: [...prior.entries, ...flags]
      };
    }
  })
});
