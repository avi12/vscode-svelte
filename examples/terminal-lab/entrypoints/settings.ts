import { defineSettings } from "vscode-svelte/entrypoints";
import * as z from "zod";

import { SECTION } from "@/utils/ids.ts";

export default defineSettings({
  section: SECTION,
  schema: {
    command: z.string().min(1).default("claude").describe("The program the agent terminal runs"),
    args: z.array(z.string()).default([]).describe("The arguments it is started with"),
    terminalName: z.string().min(1).default("Agent").describe("The agent terminal's title, which finds it again")
  }
});
