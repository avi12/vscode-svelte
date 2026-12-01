import type { ExtensionContext } from "vscode";
import { defineExtension } from "vscode-svelte/entrypoint";

import { createChecksParticipant } from "@/utils/ai/chat-participant.ts";

export default defineExtension({
  activate({ subscriptions }: ExtensionContext) {
    subscriptions.push(createChecksParticipant());
  }
});
