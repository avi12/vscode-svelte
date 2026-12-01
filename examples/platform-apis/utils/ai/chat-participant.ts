import { chat } from "vscode";
import type { ChatContext, ChatRequest, ChatResponseStream } from "vscode";

import { reportWorkspaceChecks } from "@/utils/checks/check-files.ts";
import { answerFor } from "@/utils/checks/checks.ts";
import { CHAT } from "@/utils/ids.ts";

async function answerLines({ command, prompt }: ChatRequest) {
  if (command !== CHAT.RUN_COMMAND) {
    return [answerFor(prompt)];
  }

  const { lines } = await reportWorkspaceChecks();
  return lines;
}

/** `@checks` in the chat view. It answers by itself, calling no language model. */
export function createChecksParticipant() {
  return chat.createChatParticipant(
    CHAT.PARTICIPANT,
    async (request: ChatRequest, _context: ChatContext, response: ChatResponseStream) => {
      const lines = await answerLines(request);
      response.markdown(`\`\`\`text\n${lines.join("\n")}\n\`\`\``);
    }
  );
}
