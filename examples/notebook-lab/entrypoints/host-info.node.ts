// Desktop and remote only: the web extension host's bundle leaves this file out, with its Node import
import { release, type } from "node:os";

import { defineExtension } from "vscode-svelte/entrypoint";

import { createHostItem } from "@/utils/host-item.ts";

export default defineExtension({
  activate({ subscriptions }) {
    subscriptions.push(createHostItem(`${type()} ${release()}`));
  }
});
