import { defineSettings } from "vscode-svelte/entrypoints";
import * as z from "zod";

export default defineSettings({
  section: "hostOnly",
  schema: {
    isStatusShown: z.boolean().default(true).describe("Show the number of TODOs in the status bar")
  }
});
