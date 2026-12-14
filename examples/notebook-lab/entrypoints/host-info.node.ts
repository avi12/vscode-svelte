// Desktop and remote only: the web extension host's bundle leaves this file out, with its Node import
import { release, type } from "node:os";

import { defineBackground } from "vscode-svelte/entrypoints";

import { createHostItem } from "@/utils/host-item.ts";

export default defineBackground({
  main({ subscriptions }) {
    subscriptions.push(createHostItem(`${type()} ${release()}`));
  }
});
