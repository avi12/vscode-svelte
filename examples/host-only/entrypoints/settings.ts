import { defineSettings } from "vscode-svelte/entrypoint";
import * as z from "zod";

export default defineSettings({
  section: "hostOnly",
  shape: {
    isStatusShown: z.boolean().default(true).describe("Show the number of TODOs in the status bar")
  }
});
