import type { ExtensionContext } from "vscode";
import { defineBackground } from "vscode-svelte/entrypoints";

import { createChecksParticipant } from "@/utils/ai/chat-participant.ts";

export default defineBackground({
  main({ subscriptions }: ExtensionContext) {
    subscriptions.push(createChecksParticipant());
  }
});
